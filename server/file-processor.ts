import mammoth from 'mammoth';
import Tesseract from 'tesseract.js';
import { koreanCorrector } from './korean-corrector.js';
import { extractTextFromImage, isVlmOcrModelAvailable, isOllamaAvailable } from './ollama-client.js';

// OCR 모드: 'vlm' (Ollama VLM 우선), 'tesseract' (Tesseract.js 우선), 'auto' (자동 선택)
const OCR_MODE = process.env.OCR_MODE || 'auto';

// OCR 단어 bounding box 정보
export interface OcrBoundingBox {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
}

export interface ProcessedDocument {
  id: string;
  content: string;
  metadata: {
    filename: string;
    fileType: string;
    fileUrl?: string;
    chunkIndex: number;
    totalChunks: number;
    ocrCorrected?: boolean;
    ocrCorrections?: number;
    ocrBoundingBoxes?: OcrBoundingBox[];
    elementType?: 'heading' | 'paragraph' | 'table' | 'list' | 'text';
    headingLevel?: number;
    parentHeading?: string;
    breadcrumbPath?: string;
  };
}

interface HeadingMarker {
  position: number;
  level: number;
  text: string;
  breadcrumbPath: string;
}

interface UploadedFile {
  originalname: string;
  buffer: Buffer;
}

export interface FileProcessResult {
  documents: ProcessedDocument[];
  ocrCorrected: boolean;
  ocrCorrections: number;
  ocrBoundingBoxes?: OcrBoundingBox[];
}

export class FileProcessor {
  private chunkSize = 1000;
  private chunkOverlap = 200;

  async processFile(file: UploadedFile, fileUrl?: string): Promise<FileProcessResult> {
    const fileType = this.getFileType(file.originalname);
    
    let text = '';
    let ocrCorrected = false;
    let ocrCorrections = 0;
    let ocrBoundingBoxes: OcrBoundingBox[] | undefined;
    
    switch (fileType) {
      case 'pdf':
        text = await this.processPDF(file.buffer);
        break;
      case 'docx':
        text = await this.processDOCX(file.buffer);
        break;
      case 'image':
        const imageResult = await this.processImage(file.buffer);
        text = imageResult.text;
        ocrCorrected = imageResult.corrected;
        ocrCorrections = imageResult.corrections;
        ocrBoundingBoxes = imageResult.boundingBoxes;
        break;
      case 'text':
        text = file.buffer.toString('utf-8');
        break;
      default:
        throw new Error(`지원하지 않는 파일 형식입니다.`);
    }
    
    if (!text || text.trim().length === 0) {
      throw new Error('파일에서 텍스트를 추출할 수 없습니다.');
    }
    
    const documents = this.chunkText(text, file.originalname, fileType, ocrCorrected, ocrCorrections, fileUrl, ocrBoundingBoxes);
    
    return {
      documents,
      ocrCorrected,
      ocrCorrections,
      ocrBoundingBoxes
    };
  }
  
  private async processPDF(buffer: Buffer): Promise<string> {
    try {
      // pdf-parse의 테스트 파일 로딩 버그를 우회하기 위해 lib/pdf-parse.js를 직접 import
      // 이렇게 하면 테스트 데이터 파일(./test/data/05-versions-space.pdf)을 로드하지 않음
      // @ts-ignore - pdf-parse/lib/pdf-parse.js에 타입 정의 없음
      const pdfParseLib = await import('pdf-parse/lib/pdf-parse.js');
      const pdfParse = pdfParseLib.default || pdfParseLib;
      
      // Promise.race를 사용하여 타임아웃 설정 (복잡한 PDF 처리 시 무한 대기 방지)
      const timeoutPromise = new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error('PDF 처리 시간 초과 (60초)')), 60000);
      });
      
      const data = await Promise.race([
        pdfParse(buffer),
        timeoutPromise
      ]);
      
      if (!data.text || data.text.trim().length === 0) {
        throw new Error('PDF에서 텍스트를 추출할 수 없습니다.');
      }
      
      return data.text;
    } catch (error: any) {
      // FormatError 등 PDF 구조 오류는 경고만 출력하고 빈 텍스트 반환하지 않음
      const errorMessage = error?.message || String(error);
      if (errorMessage.includes('FormatError') || errorMessage.includes('XRef')) {
        console.warn('[PDF Warning] PDF structure issue detected:', errorMessage);
        // 부분적으로 추출된 텍스트가 있으면 그것을 사용
        if (error.text && error.text.trim().length > 0) {
          console.log('[PDF Recovery] Using partially extracted text');
          return error.text;
        }
      }
      console.error('[PDF Processing Error]', error);
      throw new Error(`PDF 처리 실패: ${errorMessage}`);
    }
  }
  
  private async processDOCX(buffer: Buffer): Promise<string> {
    const result = await mammoth.extractRawText({ buffer });
    return result.value;
  }
  
  private async processImage(buffer: Buffer): Promise<{ text: string; corrected: boolean; corrections: number; ocrMethod?: string; boundingBoxes?: OcrBoundingBox[] }> {
    try {
      let text: string;
      let ocrMethod: string = 'unknown';
      let boundingBoxes: OcrBoundingBox[] | undefined;
      
      // OCR 모드에 따라 처리 방법 결정
      const useVlmOcr = await this.shouldUseVlmOcr();
      
      if (useVlmOcr) {
        // Ollama VLM 기반 OCR (폐쇄망 지원) - bounding box 미지원
        try {
          console.log('[OCR] Ollama VLM OCR 사용 중...');
          const vlmResult = await extractTextFromImage(buffer, 'Korean and English');
          text = vlmResult.text;
          ocrMethod = `VLM (${vlmResult.model})`;
          console.log(`[OCR] VLM OCR 성공: ${vlmResult.model}`);
          // VLM은 bounding box를 지원하지 않음
        } catch (vlmError: any) {
          console.warn('[OCR] VLM OCR 실패, Tesseract로 폴백:', vlmError.message);
          // VLM 실패 시 Tesseract로 폴백 시도
          const tesseractResult = await this.processTesseractOcr(buffer);
          text = tesseractResult.text;
          boundingBoxes = tesseractResult.boundingBoxes;
          ocrMethod = 'Tesseract (fallback)';
        }
      } else {
        // Tesseract OCR (인터넷 연결 필요) - bounding box 지원
        const tesseractResult = await this.processTesseractOcr(buffer);
        text = tesseractResult.text;
        boundingBoxes = tesseractResult.boundingBoxes;
        ocrMethod = 'Tesseract';
      }
      
      if (!text || text.trim().length === 0) {
        throw new Error('이미지에서 텍스트를 추출할 수 없습니다. 이미지에 텍스트가 포함되어 있는지 확인해주세요.');
      }
      
      // OCR 추출 결과 전체 로그
      console.log(`\n${'='.repeat(80)}`);
      console.log(`📝 OCR 텍스트 추출 완료 (${text.length}자) - 방법: ${ocrMethod}`);
      console.log(`${'='.repeat(80)}`);
      console.log(text);
      console.log(`${'='.repeat(80)}\n`);
      
      // 이메일, URL 등 특수 정보 추출 로그
      const emailMatches = text.match(/[\w.-]+@[\w.-]+\.\w+/gi);
      const urlMatches = text.match(/https?:\/\/[^\s]+/gi);
      
      if (emailMatches && emailMatches.length > 0) {
        console.log(`📧 추출된 이메일 주소: ${emailMatches.join(', ')}`);
      }
      if (urlMatches && urlMatches.length > 0) {
        console.log(`🔗 추출된 URL: ${urlMatches.join(', ')}`);
      }
      
      // 한국어 OCR 자동 교정 수행
      const correctionResult = koreanCorrector.correct(text);
      
      if (correctionResult.totalCorrections > 0) {
        console.log(`✏️ OCR 교정 완료: ${correctionResult.totalCorrections}개 수정`);
        console.log(`📊 교정 통계:`, koreanCorrector.getStatistics(correctionResult));
        
        return {
          text: correctionResult.correctedText,
          corrected: true,
          corrections: correctionResult.totalCorrections,
          ocrMethod,
          boundingBoxes
        };
      }
      
      return {
        text,
        corrected: false,
        corrections: 0,
        ocrMethod,
        boundingBoxes
      };
    } catch (error: any) {
      console.error('[OCR Processing Error]', error.message);
      throw new Error(`이미지 OCR 처리 실패: ${error.message}. 이미지 파일이 손상되었거나 지원되지 않는 형식일 수 있습니다.`);
    }
  }
  
  /**
   * VLM OCR 사용 여부 결정
   */
  private async shouldUseVlmOcr(): Promise<boolean> {
    // 환경 변수로 명시적 설정
    if (OCR_MODE === 'vlm') {
      return true;
    }
    if (OCR_MODE === 'tesseract') {
      return false;
    }
    
    // auto 모드: Ollama VLM이 사용 가능하면 VLM 우선
    try {
      const ollamaAvailable = await isOllamaAvailable();
      if (!ollamaAvailable) {
        console.log('[OCR] Ollama 서버 불가, Tesseract 사용');
        return false;
      }
      
      const vlmAvailable = await isVlmOcrModelAvailable();
      if (vlmAvailable) {
        console.log('[OCR] VLM OCR 모델 감지, VLM 사용');
        return true;
      }
      
      console.log('[OCR] VLM OCR 모델 없음, Tesseract 사용');
      return false;
    } catch (error) {
      console.log('[OCR] VLM 확인 실패, Tesseract 사용');
      return false;
    }
  }
  
  /**
   * Tesseract OCR 처리 (레거시, 인터넷 연결 필요)
   * bounding box 좌표 포함
   */
  private async processTesseractOcr(buffer: Buffer): Promise<{ text: string; boundingBoxes: OcrBoundingBox[] }> {
    try {
      const result = await Tesseract.recognize(buffer, 'kor+eng', {
        logger: () => {},
      });
      
      // 단어별 bounding box 추출 (Tesseract.js 구조: paragraphs > lines > words)
      const boundingBoxes: OcrBoundingBox[] = [];
      const data = result.data as any;
      
      // paragraphs > lines > words 체인으로 모든 단어 추출
      if (data.paragraphs) {
        for (const paragraph of data.paragraphs) {
          if (paragraph.lines) {
            for (const line of paragraph.lines) {
              if (line.words) {
                for (const word of line.words) {
                  if (word.text && word.text.trim() && word.bbox) {
                    boundingBoxes.push({
                      text: word.text.trim(),
                      x: word.bbox.x0,
                      y: word.bbox.y0,
                      width: word.bbox.x1 - word.bbox.x0,
                      height: word.bbox.y1 - word.bbox.y0,
                      confidence: (word.confidence || 0) / 100
                    });
                  }
                }
              }
            }
          }
        }
      }
      
      console.log(`[OCR] Extracted ${boundingBoxes.length} word bounding boxes`);
      
      return { text: result.data.text, boundingBoxes };
    } catch (tesseractError: any) {
      // 네트워크 오류 (fetch failed) 처리
      if (tesseractError.message?.includes('fetch failed') || 
          tesseractError.message?.includes('network') ||
          tesseractError.message?.includes('ENOTFOUND')) {
        console.error('[OCR] Tesseract 언어 모델 다운로드 실패 (폐쇄망 환경):', tesseractError.message);
        throw new Error(
          'OCR 기능을 사용하려면 VLM 모델이 필요합니다.\n' +
          '폐쇄망 환경에서 이미지 OCR을 사용하려면 다음 중 하나를 설치하세요:\n' +
          '  ollama pull moondream      # 1.8B, 경량, CPU 가능\n' +
          '  ollama pull llava          # 7B, 범용\n' +
          '  ollama pull llama3.2-vision # 11B, 고정확도\n\n' +
          '또는 텍스트 파일(PDF, DOCX, TXT)을 업로드해 주세요.'
        );
      }
      throw tesseractError;
    }
  }
  
  /**
   * 헤딩 레벨 감지 (문서 1 기반: 헤딩 계층 인식)
   * Markdown, 번호형, 한국어 장절, 로마자 패턴 지원
   */
  private detectHeadingLevel(line: string): { level: number; text: string } | null {
    const trimmed = line.trim();
    if (!trimmed || trimmed.length < 2 || trimmed.length > 120) return null;

    const markdownMatch = trimmed.match(/^(#{1,6})\s+(.+)/);
    if (markdownMatch) return { level: markdownMatch[1].length, text: markdownMatch[2].trim() };

    const numberedMatch = trimmed.match(/^(\d+(?:\.\d+)*)\.\s+([가-힣A-Za-z].{1,60})$/);
    if (numberedMatch) {
      const parts = numberedMatch[1].split('.');
      return { level: Math.min(parts.length, 4), text: trimmed };
    }

    const koreanChapterMatch = trimmed.match(/^(제\s*\d+\s*[장절조항])\s+(.{2,60})$/);
    if (koreanChapterMatch) {
      const markers = ['장', '절', '조', '항'];
      const markerType = koreanChapterMatch[1].match(/[장절조항]/)?.[0] || '장';
      return { level: markers.indexOf(markerType) + 1, text: trimmed };
    }

    const romanMatch = trimmed.match(/^(I{1,3}|IV|VI{0,3}|IX|XI{0,3}|XII)\.\s+([가-힣A-Za-z].{1,60})$/i);
    if (romanMatch) return { level: 1, text: trimmed };

    return null;
  }

  /**
   * 문서 구조 분석: 헤딩 마커 목록 생성 (문자 위치 기반)
   */
  private buildHeadingMarkers(text: string): HeadingMarker[] {
    const markers: HeadingMarker[] = [];
    const headingStack: { level: number; text: string }[] = [];
    let pos = 0;

    for (const line of text.split('\n')) {
      const heading = this.detectHeadingLevel(line);
      if (heading) {
        while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= heading.level) {
          headingStack.pop();
        }
        headingStack.push(heading);
        markers.push({
          position: pos,
          level: heading.level,
          text: heading.text,
          breadcrumbPath: headingStack.map(h => h.text).join(' > '),
        });
      }
      pos += line.length + 1;
    }

    return markers;
  }

  private findHeadingAtPosition(pos: number, markers: HeadingMarker[]): HeadingMarker | null {
    let current: HeadingMarker | null = null;
    for (const m of markers) {
      if (m.position <= pos) current = m;
      else break;
    }
    return current;
  }

  /**
   * 구조 인식형 텍스트 청킹 (문서 1 기반)
   * - 헤딩 계층 감지 및 breadcrumb 경로 태깅
   * - elementType (heading/paragraph) 분류
   * - 기존 오버랩 방식 유지 (하위 호환)
   */
  private chunkText(
    text: string,
    filename: string,
    fileType: string,
    ocrCorrected: boolean = false,
    ocrCorrections: number = 0,
    fileUrl?: string,
    ocrBoundingBoxes?: OcrBoundingBox[]
  ): ProcessedDocument[] {
    const chunks: ProcessedDocument[] = [];

    const headingMarkers = this.buildHeadingMarkers(text);

    const words = text.split(/\s+/);
    let currentChunk: string[] = [];
    let currentLength = 0;
    let charPos = 0;
    let chunkStartPos = 0;

    const pushChunk = (chunkWords: string[], startPos: number) => {
      if (chunkWords.length === 0) return;
      const content = chunkWords.join(' ');
      const headingMarker = this.findHeadingAtPosition(startPos, headingMarkers);

      const firstLine = content.split('\n')[0].trim();
      const headingDetected = this.detectHeadingLevel(firstLine);
      const isHeadingChunk = headingDetected !== null && content.length < 200;

      chunks.push({
        id: `${filename}-${chunks.length}`,
        content,
        metadata: {
          filename,
          fileType,
          fileUrl,
          chunkIndex: chunks.length,
          totalChunks: 0,
          ocrCorrected,
          ocrCorrections,
          ocrBoundingBoxes: chunks.length === 0 ? ocrBoundingBoxes : undefined,
          elementType: isHeadingChunk ? 'heading' : 'paragraph',
          headingLevel: isHeadingChunk ? headingDetected!.level : (headingMarker?.level),
          parentHeading: headingMarker?.text,
          breadcrumbPath: headingMarker?.breadcrumbPath,
        },
      });
    };

    for (const word of words) {
      currentChunk.push(word);
      currentLength += word.length + 1;
      charPos += word.length + 1;

      if (currentLength >= this.chunkSize) {
        pushChunk(currentChunk, chunkStartPos);
        const overlapWords = currentChunk.slice(-Math.floor(this.chunkOverlap / 10));
        currentChunk = overlapWords;
        currentLength = overlapWords.join(' ').length;
        chunkStartPos = charPos - currentLength;
      }
    }

    if (currentChunk.length > 0) {
      pushChunk(currentChunk, chunkStartPos);
    }

    chunks.forEach(chunk => { chunk.metadata.totalChunks = chunks.length; });

    return chunks;
  }
  
  private getFileType(filename: string): 'pdf' | 'docx' | 'image' | 'text' {
    const ext = filename.toLowerCase().split('.').pop();
    
    // 지원 형식: PDF, DOC, DOCX, TXT, 이미지
    if (ext === 'pdf') return 'pdf';
    if (['doc', 'docx'].includes(ext || '')) return 'docx';
    if (['png', 'jpg', 'jpeg', 'gif', 'bmp'].includes(ext || '')) return 'image';
    if (ext === 'txt') return 'text';
    
    throw new Error(`지원하지 않는 파일 형식입니다. PDF, DOC, DOCX, TXT, 이미지 파일만 가능합니다.`);
  }
}

export const fileProcessor = new FileProcessor();
