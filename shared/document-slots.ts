/**
 * 문서 템플릿 슬롯 필링 시스템
 * 목차별 사용자 입력 수집을 위한 타입 및 유틸리티
 */

export type DocumentSlotType = 'text' | 'list' | 'table' | 'date' | 'number' | 'select';

export interface DocumentSection {
  id: string;
  title: string;
  order: number;
  description?: string;
  slotType: DocumentSlotType;
  required: boolean;
  referenceKnowledge?: boolean;
  referenceDocumentTracking?: boolean;
  options?: string[];
}

export interface DocumentSlotValue {
  sectionId: string;
  value: string | string[] | Record<string, string>[];
  generatedContent?: string;
}

export interface DocumentSlotFillingState {
  templateId: string;
  templateName: string;
  sections: DocumentSection[];
  filledSlots: DocumentSlotValue[];
  currentSectionIndex: number;
  status: 'collecting' | 'generating' | 'complete' | 'cancelled';
}

export interface DocumentSlotRequest {
  templateId: string;
  templateName: string;
  section: DocumentSection;
  sectionIndex: number;
  totalSections: number;
  prompt: string;
  previousInputs: { title: string; value: string }[];
}

export interface DocumentSlotResponse {
  sectionId: string;
  value: string | string[] | Record<string, string>[];
  skipSection?: boolean;
}

export function generateSectionPrompt(
  section: DocumentSection,
  sectionIndex: number,
  totalSections: number,
  templateName: string
): string {
  const progress = `[${sectionIndex + 1}/${totalSections}]`;
  const requiredMark = section.required ? ' (필수)' : ' (선택)';
  
  let basePrompt = `${progress} **${section.title}**${requiredMark}\n\n`;
  
  if (section.description) {
    basePrompt += `${section.description}\n\n`;
  }
  
  switch (section.slotType) {
    case 'text':
      basePrompt += '이 섹션에 들어갈 내용을 입력해 주세요.';
      break;
    case 'list':
      basePrompt += '항목들을 쉼표(,)로 구분하여 입력해 주세요.\n예: 항목1, 항목2, 항목3';
      break;
    case 'table':
      basePrompt += '표 형식의 데이터를 입력해 주세요.\n각 행은 줄바꿈으로, 열은 탭 또는 | 로 구분합니다.';
      break;
    case 'date':
      basePrompt += '날짜를 입력해 주세요. (예: 2024-01-15)';
      break;
    case 'number':
      basePrompt += '숫자를 입력해 주세요.';
      break;
    case 'select':
      if (section.options && section.options.length > 0) {
        const optionList = section.options.map((opt, i) => `${i + 1}. ${opt}`).join('\n');
        basePrompt += `다음 중 하나를 선택해 주세요:\n${optionList}`;
      } else {
        basePrompt += '선택 항목을 입력해 주세요.';
      }
      break;
  }
  
  if (!section.required) {
    basePrompt += '\n\n건너뛰려면 "건너뛰기"를 입력하세요.';
  }
  
  return basePrompt;
}

export function parseSlotInput(
  input: string,
  slotType: DocumentSlotType
): string | string[] | Record<string, string>[] {
  const trimmedInput = input.trim();
  
  switch (slotType) {
    case 'list':
      return trimmedInput.split(/[,，]/).map(item => item.trim()).filter(Boolean);
      
    case 'table':
      const rows = trimmedInput.split('\n').filter(Boolean);
      return rows.map(row => {
        const cells = row.split(/[|\t]/).map(cell => cell.trim());
        const rowData: Record<string, string> = {};
        cells.forEach((cell, index) => {
          rowData[`col${index + 1}`] = cell;
        });
        return rowData;
      });
      
    case 'date':
      const dateMatch = trimmedInput.match(/(\d{4})[-./년]?\s*(\d{1,2})[-./월]?\s*(\d{1,2})/);
      if (dateMatch) {
        const [, year, month, day] = dateMatch;
        return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
      }
      return trimmedInput;
      
    case 'number':
      const numericValue = trimmedInput.replace(/[^0-9.-]/g, '');
      return numericValue || trimmedInput;
      
    case 'text':
    case 'select':
    default:
      return trimmedInput;
  }
}

export function validateSlotInput(
  input: string,
  section: DocumentSection
): { valid: boolean; error?: string } {
  const trimmedInput = input.trim();
  
  if (trimmedInput.toLowerCase() === '건너뛰기' || trimmedInput === '') {
    if (section.required) {
      return { valid: false, error: `"${section.title}"은(는) 필수 항목입니다.` };
    }
    return { valid: true };
  }
  
  switch (section.slotType) {
    case 'date':
      const datePattern = /(\d{4})[-./년]?\s*(\d{1,2})[-./월]?\s*(\d{1,2})/;
      if (!datePattern.test(trimmedInput)) {
        return { valid: false, error: '올바른 날짜 형식을 입력해 주세요. (예: 2024-01-15)' };
      }
      break;
      
    case 'number':
      const numericValue = parseFloat(trimmedInput.replace(/[^0-9.-]/g, ''));
      if (isNaN(numericValue)) {
        return { valid: false, error: '숫자를 입력해 주세요.' };
      }
      break;
      
    case 'select':
      if (section.options && section.options.length > 0) {
        const inputLower = trimmedInput.toLowerCase();
        const numericChoice = parseInt(trimmedInput, 10);
        
        const isValidOption = section.options.some(opt => 
          opt.toLowerCase() === inputLower
        );
        const isValidNumber = !isNaN(numericChoice) && 
          numericChoice >= 1 && 
          numericChoice <= section.options.length;
          
        if (!isValidOption && !isValidNumber) {
          return { 
            valid: false, 
            error: `올바른 선택지를 입력해 주세요: ${section.options.join(', ')}` 
          };
        }
      }
      break;
  }
  
  return { valid: true };
}

export function isSkipInput(input: string): boolean {
  const skipPatterns = ['건너뛰기', '스킵', 'skip', '패스', 'pass', '다음', '없음'];
  const normalizedInput = input.trim().toLowerCase();
  return skipPatterns.some(pattern => normalizedInput === pattern);
}

export function formatFilledSlot(
  section: DocumentSection,
  value: string | string[] | Record<string, string>[]
): string {
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return '(입력 없음)';
    }
    
    if (typeof value[0] === 'object') {
      const tableData = value as Record<string, string>[];
      return tableData.map(row => Object.values(row).join(' | ')).join('\n');
    }
    
    return (value as string[]).join(', ');
  }
  
  return value || '(입력 없음)';
}

export function createInitialSlotFillingState(
  templateId: string,
  templateName: string,
  sections: DocumentSection[]
): DocumentSlotFillingState {
  const sortedSections = [...sections].sort((a, b) => a.order - b.order);
  
  return {
    templateId,
    templateName,
    sections: sortedSections,
    filledSlots: [],
    currentSectionIndex: 0,
    status: 'collecting',
  };
}

export function advanceToNextSection(
  state: DocumentSlotFillingState,
  response: DocumentSlotResponse
): DocumentSlotFillingState {
  const newFilledSlots = [...state.filledSlots];
  
  if (!response.skipSection) {
    newFilledSlots.push({
      sectionId: response.sectionId,
      value: response.value,
    });
  }
  
  const nextIndex = state.currentSectionIndex + 1;
  const isComplete = nextIndex >= state.sections.length;
  
  return {
    ...state,
    filledSlots: newFilledSlots,
    currentSectionIndex: nextIndex,
    status: isComplete ? 'generating' : 'collecting',
  };
}

export function getCurrentSection(
  state: DocumentSlotFillingState
): DocumentSection | null {
  if (state.currentSectionIndex >= state.sections.length) {
    return null;
  }
  return state.sections[state.currentSectionIndex];
}

export function getCompletedSummary(
  state: DocumentSlotFillingState
): { title: string; value: string }[] {
  return state.sections.map((section, index) => {
    if (index >= state.currentSectionIndex) {
      return { title: section.title, value: '(미입력)' };
    }
    
    const filled = state.filledSlots.find(s => s.sectionId === section.id);
    if (!filled) {
      return { title: section.title, value: '(건너뜀)' };
    }
    
    return {
      title: section.title,
      value: formatFilledSlot(section, filled.value),
    };
  });
}
