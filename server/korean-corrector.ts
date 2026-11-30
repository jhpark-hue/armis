/**
 * 한국어 OCR 후처리 교정 시스템
 * 규칙 기반 접근법으로 OCR 오류를 자동 수정
 */

interface CorrectionResult {
  originalText: string;
  correctedText: string;
  corrections: Array<{
    position: number;
    original: string;
    corrected: string;
    confidence: number;
    reason: string;
  }>;
  totalCorrections: number;
}

/**
 * 한국어 OCR 교정기
 */
export class KoreanOCRCorrector {
  private confusionPairs: Map<string, string[]>;
  private commonWords: Set<string>;
  
  constructor() {
    this.confusionPairs = this.initConfusionPairs();
    this.commonWords = this.initCommonWords();
  }

  /**
   * OCR에서 자주 혼동되는 한글 자모 쌍
   */
  private initConfusionPairs(): Map<string, string[]> {
    const pairs = new Map<string, string[]>();
    
    // 시각적으로 유사한 자모
    pairs.set('ㅂ', ['ㅍ', 'ㅃ']);
    pairs.set('ㅍ', ['ㅂ', 'ㅃ']);
    pairs.set('ㅈ', ['ㅊ', 'ㅉ']);
    pairs.set('ㅊ', ['ㅈ', 'ㅉ']);
    pairs.set('ㄱ', ['ㄴ', 'ㄲ']);
    pairs.set('ㄴ', ['ㄱ', 'ㄷ']);
    pairs.set('ㄷ', ['ㄹ', 'ㄸ']);
    pairs.set('ㅁ', ['ㅂ']);
    pairs.set('ㅇ', ['ㅎ']);
    pairs.set('ㅎ', ['ㅇ']);
    pairs.set('ㅗ', ['ㅜ', 'ㅛ']);
    pairs.set('ㅜ', ['ㅗ', 'ㅠ']);
    pairs.set('ㅏ', ['ㅓ']);
    pairs.set('ㅓ', ['ㅏ']);
    
    return pairs;
  }

  /**
   * 일반적인 한국어 단어 사전 (빈도 높은 단어들)
   */
  private initCommonWords(): Set<string> {
    return new Set([
      // 조사
      '이', '가', '을', '를', '은', '는', '의', '에', '에서', '으로', '로', '와', '과',
      '도', '만', '부터', '까지', '에게', '한테', '께', '보다', '처럼', '같이',
      
      // 어미
      '입니다', '습니다', '됩니다', '있습니다', '없습니다', '했습니다', '합니다',
      '이다', '하다', '되다', '있다', '없다', '하였다', '했다', '한다', '된다',
      
      // 명사
      '것', '수', '등', '때', '곳', '데', '지', '중', '점', '사람', '일', '말', '년', '월', '일',
      '시간', '경우', '문제', '결과', '방법', '이유', '상태', '내용', '정보', '자료',
      '데이터', '분석', '통계', '수치', '비율', '평균', '합계', '총계',
      
      // 동사
      '하는', '되는', '있는', '없는', '보는', '주는', '가는', '오는', '만드는', '사용하는',
      '처리하는', '진행하는', '실행하는', '확인하는', '검증하는', '생성하는',
      
      // 형용사
      '좋은', '나쁜', '큰', '작은', '많은', '적은', '높은', '낮은', '빠른', '느린',
      '중요한', '필요한', '가능한', '불가능한', '정확한', '부정확한',
      
      // 부사
      '매우', '아주', '정말', '너무', '조금', '약간', '거의', '전혀', '항상', '가끔',
      '자주', '빨리', '천천히', '다시', '먼저', '나중에', '이미', '아직',
      
      // 접속사
      '그리고', '그러나', '하지만', '또한', '또는', '만약', '왜냐하면', '따라서',
      
      // 숫자
      '하나', '둘', '셋', '넷', '다섯', '영', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구', '십', '백', '천', '만', '억',
      
      // 비즈니스/SR 관련
      '요청', '처리', '완료', '대기', '진행', '승인', '반려', '확인', '검토', '접수',
      '고객', '사용자', '관리자', '담당자', '부서', '팀', '회사', '업체',
      '서비스', '제품', '시스템', '프로그램', '애플리케이션', '솔루션',
      '문서', '보고서', '계획', '일정', '기한', '마감', '납기',
      '금액', '비용', '예산', '지출', '수입', '매출', '이익', '손실',
    ]);
  }

  /**
   * 메인 교정 함수
   */
  public correct(text: string): CorrectionResult {
    const originalText = text;
    const corrections: CorrectionResult['corrections'] = [];
    
    let currentText = text;
    
    // 1단계: 명백한 자모 혼동 수정
    const step1 = this.correctConfusedCharacters(currentText);
    currentText = step1.text;
    corrections.push(...step1.corrections);
    
    // 2단계: 띄어쓰기 수정 (조사 분리)
    const step2 = this.correctSpacing(currentText);
    currentText = step2.text;
    corrections.push(...step2.corrections);
    
    // 3단계: 사전 기반 단어 수정
    const step3 = this.correctWords(currentText);
    currentText = step3.text;
    corrections.push(...step3.corrections);
    
    return {
      originalText,
      correctedText: currentText,
      corrections,
      totalCorrections: corrections.length
    };
  }

  /**
   * 자주 혼동되는 문자 패턴 수정
   */
  private correctConfusedCharacters(text: string): { text: string; corrections: any[] } {
    const corrections: any[] = [];
    let result = text;
    
    // 일반적인 OCR 오류 패턴
    const patterns = [
      // "안됩니닥" -> "안됩니다"
      { pattern: /니닥\b/g, replacement: '니다', reason: '어미 교정' },
      { pattern: /습니닥\b/g, replacement: '습니다', reason: '어미 교정' },
      { pattern: /입니닥\b/g, replacement: '입니다', reason: '어미 교정' },
      
      // "잇습니다" -> "있습니다"
      { pattern: /\b잇습/g, replacement: '있습', reason: '동사 교정' },
      { pattern: /\b업습/g, replacement: '없습', reason: '동사 교정' },
      
      // "하엿습니다" -> "하였습니다"
      { pattern: /엿습/g, replacement: '였습', reason: '과거형 교정' },
      
      // "테스ㅌ" -> "테스트"
      { pattern: /([가-힣])ㅌ\b/g, replacement: '$1트', reason: '불완전 음절 교정' },
      { pattern: /([가-힣])ㅍ\b/g, replacement: '$1프', reason: '불완전 음절 교정' },
      { pattern: /([가-힣])ㄱ\b/g, replacement: '$1그', reason: '불완전 음절 교정' },
      { pattern: /([가-힣])ㄴ\b/g, replacement: '$1느', reason: '불완전 음절 교정' },
    ];
    
    for (const { pattern, replacement, reason } of patterns) {
      const matches = Array.from(result.matchAll(pattern));
      for (const match of matches) {
        if (match.index !== undefined) {
          corrections.push({
            position: match.index,
            original: match[0],
            corrected: replacement,
            confidence: 0.9,
            reason
          });
        }
      }
      result = result.replace(pattern, replacement);
    }
    
    return { text: result, corrections };
  }

  /**
   * 띄어쓰기 교정 (조사 분리/결합)
   */
  private correctSpacing(text: string): { text: string; corrections: any[] } {
    const corrections: any[] = [];
    let result = text;
    
    // 조사가 앞 단어에 붙어야 하는 경우
    const particles = ['이', '가', '을', '를', '은', '는', '의', '에', '도', '만', '와', '과'];
    
    for (const particle of particles) {
      // "단어 가" -> "단어가" (조사 앞 공백 제거)
      const pattern = new RegExp(`([가-힣])\\s+(${particle})\\s+`, 'g');
      const replacement = `$1${particle} `;
      
      const matches = Array.from(result.matchAll(pattern));
      for (const match of matches) {
        if (match.index !== undefined) {
          corrections.push({
            position: match.index,
            original: match[0],
            corrected: replacement,
            confidence: 0.85,
            reason: '조사 띄어쓰기 교정'
          });
        }
      }
      result = result.replace(pattern, replacement);
    }
    
    return { text: result, corrections };
  }

  /**
   * 사전 기반 단어 교정
   */
  private correctWords(text: string): { text: string; corrections: any[] } {
    const corrections: any[] = [];
    let result = text;
    
    // 단어 단위로 분리
    const words = text.split(/\s+/);
    const correctedWords: string[] = [];
    
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      
      // 이미 사전에 있는 단어는 그대로
      if (this.commonWords.has(word)) {
        correctedWords.push(word);
        continue;
      }
      
      // 편집 거리가 1인 후보 찾기
      const candidates = this.findCandidates(word);
      
      if (candidates.length > 0) {
        const bestCandidate = candidates[0];
        correctedWords.push(bestCandidate);
        
        if (bestCandidate !== word) {
          corrections.push({
            position: text.indexOf(word),
            original: word,
            corrected: bestCandidate,
            confidence: 0.7,
            reason: '사전 기반 교정'
          });
        }
      } else {
        correctedWords.push(word);
      }
    }
    
    result = correctedWords.join(' ');
    return { text: result, corrections };
  }

  /**
   * 편집 거리 기반 후보 찾기
   */
  private findCandidates(word: string): string[] {
    const candidates: Array<{ word: string; distance: number }> = [];
    
    const dictWords = Array.from(this.commonWords);
    for (const dictWord of dictWords) {
      const distance = this.levenshteinDistance(word, dictWord);
      
      // 편집 거리가 1 이하인 경우만
      if (distance <= 1 && distance > 0) {
        candidates.push({ word: dictWord, distance });
      }
    }
    
    // 거리가 가까운 순으로 정렬
    candidates.sort((a, b) => a.distance - b.distance);
    
    return candidates.map(c => c.word);
  }

  /**
   * 레벤슈타인 거리 계산 (편집 거리)
   */
  private levenshteinDistance(str1: string, str2: string): number {
    const len1 = str1.length;
    const len2 = str2.length;
    const matrix: number[][] = [];
    
    if (len1 === 0) return len2;
    if (len2 === 0) return len1;
    
    // 행렬 초기화
    for (let i = 0; i <= len1; i++) {
      matrix[i] = [i];
    }
    for (let j = 0; j <= len2; j++) {
      matrix[0][j] = j;
    }
    
    // 거리 계산
    for (let i = 1; i <= len1; i++) {
      for (let j = 1; j <= len2; j++) {
        const cost = str1[i - 1] === str2[j - 1] ? 0 : 1;
        matrix[i][j] = Math.min(
          matrix[i - 1][j] + 1,      // 삭제
          matrix[i][j - 1] + 1,      // 삽입
          matrix[i - 1][j - 1] + cost // 교체
        );
      }
    }
    
    return matrix[len1][len2];
  }

  /**
   * 교정 통계 생성
   */
  public getStatistics(result: CorrectionResult): {
    totalCorrections: number;
    highConfidence: number;
    mediumConfidence: number;
    lowConfidence: number;
    byReason: Record<string, number>;
  } {
    const stats = {
      totalCorrections: result.totalCorrections,
      highConfidence: 0,
      mediumConfidence: 0,
      lowConfidence: 0,
      byReason: {} as Record<string, number>
    };
    
    for (const correction of result.corrections) {
      if (correction.confidence >= 0.85) {
        stats.highConfidence++;
      } else if (correction.confidence >= 0.7) {
        stats.mediumConfidence++;
      } else {
        stats.lowConfidence++;
      }
      
      stats.byReason[correction.reason] = (stats.byReason[correction.reason] || 0) + 1;
    }
    
    return stats;
  }
}

// 싱글톤 인스턴스
export const koreanCorrector = new KoreanOCRCorrector();
