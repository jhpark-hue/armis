/**
 * 온보딩 튜토리얼 오버레이
 * 
 * 첫 방문 사용자에게 주요 기능 안내
 * KWCAG 웹 접근성 지침 준수
 */

import { useState, useEffect, useRef, useCallback } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Upload, HelpCircle, ChevronRight, ChevronLeft, FileEdit, Heart, Columns, MessageSquareText, Languages } from "lucide-react";

const ONBOARDING_KEY = "ai-platform-onboarding-v5";

interface OnboardingStep {
  id: number;
  title: string;
  description: string;
  icon: typeof Upload;
  details: string[];
  iconBgClass: string;
  iconTextClass: string;
  borderClass: string;
}

const ONBOARDING_STEPS: OnboardingStep[] = [
  {
    id: 1,
    title: "파일 첨부 및 검색",
    description: "분석할 파일을 첨부하고 내용을 검색하세요",
    icon: Upload,
    iconBgClass: "bg-primary/10",
    iconTextClass: "text-primary",
    borderClass: "border-primary/20",
    details: [
      "왼쪽 사이드바의 '파일 첨부' 버튼을 클릭합니다",
      "Excel, CSV, PDF, Word 등 다양한 형식을 지원합니다",
      "파일 업로드 후 채팅창에서 질문하면 파일 내용을 검색합니다",
      "예: '매출 현황을 알려줘', '이번 달 통계는?'",
    ],
  },
  {
    id: 2,
    title: "분석 도움말 사용",
    description: "AI가 추천하는 분석 질문을 활용하세요",
    icon: HelpCircle,
    iconBgClass: "bg-primary/10",
    iconTextClass: "text-primary",
    borderClass: "border-primary/20",
    details: [
      "파일 업로드 후 '분석 도움말' 버튼이 나타납니다",
      "데이터 유형에 맞는 분석 질문을 AI가 자동으로 추천합니다",
      "추천 질문을 클릭하면 바로 분석이 시작됩니다",
      "통계 분석, 시각화, 추세 분석 등 다양한 분석을 수행할 수 있습니다",
    ],
  },
  {
    id: 3,
    title: "텍스트 및 키워드 분석",
    description: "문서와 텍스트에서 핵심 정보를 추출하세요",
    icon: MessageSquareText,
    iconBgClass: "bg-violet-500/10 dark:bg-violet-400/10",
    iconTextClass: "text-violet-600 dark:text-violet-400",
    borderClass: "border-violet-500/20 dark:border-violet-400/20",
    details: [
      "채팅에서 '가장 많이 언급된 단어는?', '키워드 분석해줘'라고 질문하세요",
      "텍스트 데이터에서 자주 사용된 단어, 주요 명사/동사를 자동 추출합니다",
      "개체명 인식(NER)으로 인물, 조직, 장소 등을 식별합니다",
      "민원, 리뷰, 설문 응답 등 텍스트 데이터 분석에 유용합니다",
    ],
  },
  {
    id: 4,
    title: "컬럼 선택 기능",
    description: "분석에 필요한 컬럼을 쉽게 선택하세요",
    icon: Columns,
    iconBgClass: "bg-blue-500/10 dark:bg-blue-400/10",
    iconTextClass: "text-blue-600 dark:text-blue-400",
    borderClass: "border-blue-500/20 dark:border-blue-400/20",
    details: [
      "t-검정, ANOVA, 카이제곱 등 통계 분석 요청 시 활성화됩니다",
      "분석에 필요한 컬럼이 지정되지 않으면 파란색 안내창이 표시됩니다",
      "추천 컬럼 버튼을 클릭하면 해당 컬럼으로 분석이 자동 실행됩니다",
      "예: 't-검정 해줘' → 그룹 컬럼과 값 컬럼 선택 안내 표시",
    ],
  },
  {
    id: 5,
    title: "업무 비서 모드",
    description: "문서 작성과 업무 지원을 받으세요",
    icon: FileEdit,
    iconBgClass: "bg-emerald-500/10 dark:bg-emerald-400/10",
    iconTextClass: "text-emerald-600 dark:text-emerald-400",
    borderClass: "border-emerald-500/20 dark:border-emerald-400/20",
    details: [
      "채팅창에 '업무 비서'라고 입력하면 업무 비서 모드로 전환됩니다",
      "보고서, 기획서, 이메일 등 비즈니스 문서 작성을 도와드립니다",
      "두괄식 구조로 핵심 내용을 먼저 제시합니다",
      "예: '주간 업무 보고서 작성해줘', '거래처 이메일 초안 만들어줘'",
    ],
  },
  {
    id: 6,
    title: "상담 비서 모드",
    description: "고민 상담과 정서적 지원을 받으세요",
    icon: Heart,
    iconBgClass: "bg-rose-500/10 dark:bg-rose-400/10",
    iconTextClass: "text-rose-600 dark:text-rose-400",
    borderClass: "border-rose-500/20 dark:border-rose-400/20",
    details: [
      "채팅창에 '상담 비서'라고 입력하면 상담 비서 모드로 전환됩니다",
      "따뜻한 색상의 편안한 분위기로 대화할 수 있습니다",
      "업무 스트레스, 대인관계 등 다양한 고민을 나눌 수 있습니다",
      "공감과 경청 중심의 대화로 마음의 안정을 찾으세요",
    ],
  },
  {
    id: 7,
    title: "영어 비서 모드",
    description: "영어 학습과 TOEIC 준비를 도와드립니다",
    icon: Languages,
    iconBgClass: "bg-indigo-500/10 dark:bg-indigo-400/10",
    iconTextClass: "text-indigo-600 dark:text-indigo-400",
    borderClass: "border-indigo-500/20 dark:border-indigo-400/20",
    details: [
      "채팅창에 '영어 비서'라고 입력하면 영어 비서 모드로 전환됩니다",
      "자연스러운 미국식 영어로 대화하며, 실수는 부드럽게 교정해줍니다",
      "'Daily Challenge' 또는 '오늘의 과제'로 TOEIC 문제와 토론 주제를 받아보세요",
      "어려운 단어는 한국어 뜻을 괄호 안에 표시해줍니다",
    ],
  },
];

export function OnboardingOverlay() {
  const [isOpen, setIsOpen] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const hasSeenOnboarding = localStorage.getItem(ONBOARDING_KEY);
    if (!hasSeenOnboarding) {
      setIsOpen(true);
    }
  }, []);

  useEffect(() => {
    // Dialog가 열리면 자동으로 포커스가 설정됨 (Radix Dialog 기본 동작)
  }, [isOpen]);

  const handleClose = useCallback(() => {
    localStorage.setItem(ONBOARDING_KEY, "true");
    setIsOpen(false);
  }, []);

  const handleNext = useCallback(() => {
    if (currentStep < ONBOARDING_STEPS.length - 1) {
      setCurrentStep((prev) => prev + 1);
    } else {
      handleClose();
    }
  }, [currentStep, handleClose]);

  const handlePrev = useCallback(() => {
    if (currentStep > 0) {
      setCurrentStep((prev) => prev - 1);
    }
  }, [currentStep]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        handleNext();
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        handlePrev();
      } else if (e.key === "Escape") {
        handleClose();
      }
    },
    [handleNext, handlePrev, handleClose]
  );

  const step = ONBOARDING_STEPS[currentStep];
  const StepIcon = step.icon;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent
        className="sm:max-w-lg"
        onKeyDown={handleKeyDown}
        aria-labelledby="onboarding-title"
        aria-describedby="onboarding-description"
      >
        <DialogHeader>
          <DialogTitle id="onboarding-title" className="text-xl font-semibold pr-8">
            AI 빅데이터 분석 플랫폼 사용 안내
          </DialogTitle>
          <DialogDescription id="onboarding-description" className="sr-only">
            플랫폼 주요 기능 안내 튜토리얼입니다. 좌우 화살표 키로 단계를 이동할 수 있습니다.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4" role="region" aria-live="polite">
          <Card className={step.borderClass}>
            <CardHeader className="pb-3">
              <div className="flex items-center gap-3">
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-full ${step.iconBgClass}`}
                  aria-hidden="true"
                >
                  <StepIcon className={`h-5 w-5 ${step.iconTextClass}`} />
                </div>
                <div>
                  <CardTitle className="text-lg">
                    <span className="text-muted-foreground mr-2" aria-label={`${step.id}단계`}>
                      {step.id}.
                    </span>
                    {step.title}
                  </CardTitle>
                  <p className="text-sm text-muted-foreground mt-1">{step.description}</p>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2" role="list" aria-label={`${step.title} 상세 안내`}>
                {step.details.map((detail, idx) => (
                  <li key={idx} className="flex items-start gap-2 text-sm">
                    <span className="text-primary mt-0.5" aria-hidden="true">
                      •
                    </span>
                    <span>{detail}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>

        <div className="flex items-center justify-between mt-6">
          <div
            className="flex gap-1"
            role="tablist"
            aria-label="튜토리얼 단계"
          >
            {ONBOARDING_STEPS.map((_, idx) => (
              <button
                key={idx}
                onClick={() => setCurrentStep(idx)}
                className={`h-2 w-8 rounded-full transition-colors ${
                  idx === currentStep ? "bg-primary" : "bg-muted hover:bg-muted-foreground/30"
                }`}
                role="tab"
                aria-selected={idx === currentStep}
                aria-label={`${idx + 1}단계로 이동`}
                data-testid={`button-step-${idx + 1}`}
              />
            ))}
          </div>

          <div className="flex gap-2">
            {currentStep > 0 && (
              <Button
                variant="outline"
                onClick={handlePrev}
                aria-label="이전 단계"
                data-testid="button-prev-step"
              >
                <ChevronLeft className="h-4 w-4 mr-1" aria-hidden="true" />
                이전
              </Button>
            )}
            <Button
              onClick={handleNext}
              aria-label={currentStep < ONBOARDING_STEPS.length - 1 ? "다음 단계" : "시작하기"}
              data-testid="button-next-step"
            >
              {currentStep < ONBOARDING_STEPS.length - 1 ? (
                <>
                  다음
                  <ChevronRight className="h-4 w-4 ml-1" aria-hidden="true" />
                </>
              ) : (
                "시작하기"
              )}
            </Button>
          </div>
        </div>

        <p className="text-xs text-center text-muted-foreground mt-4">
          이 안내는 다시 표시되지 않습니다. 도움이 필요하시면 언제든 질문해 주세요.
        </p>
      </DialogContent>
    </Dialog>
  );
}
