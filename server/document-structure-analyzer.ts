import mammoth from 'mammoth';
import * as fs from 'fs';
import * as path from 'path';

interface DocumentSection {
  id: string;
  title: string;
  description: string;
  order: number;
  required: boolean;
}

interface AnalysisResult {
  title: string;
  sections: DocumentSection[];
  description: string;
}

export async function analyzeDocumentStructure(filePath: string): Promise<AnalysisResult> {
  const ext = path.extname(filePath).toLowerCase();
  
  if (ext === '.docx' || ext === '.doc') {
    return analyzeWordDocument(filePath);
  } else if (ext === '.pdf') {
    return analyzePdfDocument(filePath);
  } else if (ext === '.pptx' || ext === '.ppt') {
    return analyzePresentationDocument(filePath);
  }
  
  throw new Error(`지원하지 않는 파일 형식입니다: ${ext}`);
}

async function analyzeWordDocument(filePath: string): Promise<AnalysisResult> {
  const buffer = fs.readFileSync(filePath);
  
  const result = await mammoth.extractRawText({ buffer });
  const text = result.value;
  
  const htmlResult = await mammoth.convertToHtml({ buffer });
  const html = htmlResult.value;
  
  const sections: DocumentSection[] = [];
  let order = 0;
  
  const lines = text.split('\n').map(line => line.trim()).filter(line => line.length > 0);
  
  let documentTitle = '';
  
  const romanNumeralPattern = /^(I{1,3}|IV|V|VI{0,3}|IX|X)\.\s+(.+)/i;
  const numberedPattern = /^(\d+)\.\s+(.+)/;
  const koreanNumberPattern = /^([일이삼사오육칠팔구십]+)\.\s+(.+)/;
  const specialSectionPattern = /^(Abstract|Keywords|서론|본론|결론|참고문헌|References|사사표기|Acknowledgment|목차|부록|Appendix|Introduction|Methodology|Results|Discussion|Conclusion)/i;
  const angleBracketPattern = /^<(표|그림|Table|Figure)\s*\d+>/;
  
  const abstractKeywordsPattern = /^(Abstract|Keywords)\s*[–\-:]/i;
  
  const sectionTitles: Set<string> = new Set();
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    
    if (i === 0 && line.length > 5 && line.length < 100) {
      documentTitle = line;
      continue;
    }
    
    let sectionTitle = '';
    let isSection = false;
    
    const abstractKeywordsMatch = line.match(abstractKeywordsPattern);
    if (abstractKeywordsMatch) {
      sectionTitle = abstractKeywordsMatch[1];
      isSection = true;
    }
    
    if (!isSection) {
      const romanMatch = line.match(romanNumeralPattern);
      if (romanMatch) {
        sectionTitle = romanMatch[2];
        isSection = true;
      }
    }
    
    if (!isSection) {
      const numberedMatch = line.match(numberedPattern);
      if (numberedMatch && parseInt(numberedMatch[1]) <= 20) {
        sectionTitle = numberedMatch[2];
        isSection = true;
      }
    }
    
    if (!isSection) {
      const koreanMatch = line.match(koreanNumberPattern);
      if (koreanMatch) {
        sectionTitle = koreanMatch[2];
        isSection = true;
      }
    }
    
    if (!isSection) {
      const specialMatch = line.match(specialSectionPattern);
      if (specialMatch) {
        sectionTitle = specialMatch[1];
        isSection = true;
      }
    }
    
    if (isSection && sectionTitle && !sectionTitles.has(sectionTitle.toLowerCase())) {
      sectionTitles.add(sectionTitle.toLowerCase());
      sections.push({
        id: `section_${order + 1}`,
        title: sectionTitle,
        description: `${sectionTitle} 섹션의 내용을 작성합니다.`,
        order: order,
        required: true,
      });
      order++;
    }
  }
  
  if (sections.length === 0) {
    const defaultSections = detectDefaultSections(text);
    sections.push(...defaultSections);
  }
  
  if (text.toLowerCase().includes('abstract') && !sections.find(s => s.title.toLowerCase().includes('abstract'))) {
    sections.unshift({
      id: 'section_abstract',
      title: 'Abstract',
      description: '논문의 요약을 작성합니다.',
      order: 0,
      required: true,
    });
    sections.forEach((s, i) => { if (s.id !== 'section_abstract') s.order = i; });
  }
  
  if (text.toLowerCase().includes('keyword') && !sections.find(s => s.title.toLowerCase().includes('keyword'))) {
    const abstractIdx = sections.findIndex(s => s.title.toLowerCase().includes('abstract'));
    const insertIdx = abstractIdx >= 0 ? abstractIdx + 1 : 0;
    sections.splice(insertIdx, 0, {
      id: 'section_keywords',
      title: 'Keywords',
      description: '핵심 키워드를 작성합니다.',
      order: insertIdx,
      required: true,
    });
    sections.forEach((s, i) => s.order = i);
  }
  
  return {
    title: documentTitle || '문서 템플릿',
    sections,
    description: `${documentTitle || '문서'}의 구조를 분석하여 생성된 템플릿입니다.`,
  };
}

function detectDefaultSections(text: string): DocumentSection[] {
  const sections: DocumentSection[] = [];
  let order = 0;
  
  const commonSections = [
    { keyword: '서론', title: '서론', desc: '연구의 배경과 목적을 작성합니다.' },
    { keyword: '본론', title: '본론', desc: '연구의 주요 내용을 작성합니다.' },
    { keyword: '결론', title: '결론', desc: '연구의 결론과 시사점을 작성합니다.' },
    { keyword: '참고문헌', title: '참고문헌', desc: '참고한 문헌 목록을 작성합니다.' },
    { keyword: 'introduction', title: 'Introduction', desc: 'Write the background and purpose of the research.' },
    { keyword: 'methodology', title: 'Methodology', desc: 'Describe the research methodology.' },
    { keyword: 'results', title: 'Results', desc: 'Present the research results.' },
    { keyword: 'conclusion', title: 'Conclusion', desc: 'Summarize the conclusions.' },
    { keyword: 'references', title: 'References', desc: 'List the references.' },
  ];
  
  const lowerText = text.toLowerCase();
  
  for (const section of commonSections) {
    if (lowerText.includes(section.keyword)) {
      sections.push({
        id: `section_${order + 1}`,
        title: section.title,
        description: section.desc,
        order: order,
        required: true,
      });
      order++;
    }
  }
  
  if (sections.length === 0) {
    sections.push(
      { id: 'section_1', title: '개요', description: '문서의 개요를 작성합니다.', order: 0, required: true },
      { id: 'section_2', title: '본문', description: '문서의 본문을 작성합니다.', order: 1, required: true },
      { id: 'section_3', title: '결론', description: '문서의 결론을 작성합니다.', order: 2, required: false },
    );
  }
  
  return sections;
}

async function analyzePdfDocument(filePath: string): Promise<AnalysisResult> {
  return {
    title: 'PDF 문서 템플릿',
    sections: [
      { id: 'section_1', title: '개요', description: '문서의 개요를 작성합니다.', order: 0, required: true },
      { id: 'section_2', title: '본문', description: '문서의 본문을 작성합니다.', order: 1, required: true },
      { id: 'section_3', title: '결론', description: '문서의 결론을 작성합니다.', order: 2, required: false },
    ],
    description: 'PDF 문서에서 추출된 템플릿입니다.',
  };
}

async function analyzePresentationDocument(filePath: string): Promise<AnalysisResult> {
  return {
    title: '프레젠테이션 템플릿',
    sections: [
      { id: 'section_1', title: '표지', description: '프레젠테이션 제목과 발표자 정보', order: 0, required: true },
      { id: 'section_2', title: '목차', description: '발표 내용 목차', order: 1, required: false },
      { id: 'section_3', title: '서론', description: '배경 및 목적 소개', order: 2, required: true },
      { id: 'section_4', title: '본론', description: '주요 내용', order: 3, required: true },
      { id: 'section_5', title: '결론', description: '요약 및 결론', order: 4, required: true },
      { id: 'section_6', title: 'Q&A', description: '질의응답', order: 5, required: false },
    ],
    description: '프레젠테이션 문서에서 추출된 템플릿입니다.',
  };
}

export async function analyzeDocumentWithAI(filePath: string, aiAnalyze: (text: string) => Promise<DocumentSection[]>): Promise<AnalysisResult> {
  const basicResult = await analyzeDocumentStructure(filePath);
  
  try {
    const buffer = fs.readFileSync(filePath);
    const result = await mammoth.extractRawText({ buffer });
    const text = result.value.substring(0, 5000);
    
    const aiSections = await aiAnalyze(text);
    if (aiSections && aiSections.length > 0) {
      return {
        ...basicResult,
        sections: aiSections,
      };
    }
  } catch (error) {
    console.error('[DocumentAnalyzer] AI analysis failed, using basic analysis:', error);
  }
  
  return basicResult;
}
