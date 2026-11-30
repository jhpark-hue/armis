import { z } from "zod";

export const stepLabels = {
  input: "질문 입력",
  search: "문서 검색",
  cognitive: "인지 검색",
  transform: "질문 변환",
  answer: "모델 답변",
  output: "채팅 출력",
} as const;

const step = z.discriminatedUnion("type", [
  z.object({ type: z.literal("input") }),
  z.object({ type: z.literal("search"), mode: z.literal("keyword").optional(), topK: z.number().int().min(1).max(5).optional(), chunkLength: z.number().int().min(100).max(1000).optional() }),
  z.object({ type: z.literal("cognitive") }),
  z.object({ type: z.literal("transform"), instruction: z.string().trim().min(1).max(500) }),
  z.object({ type: z.literal("answer"), instruction: z.string().trim().max(2000).default(""), model: z.string().regex(/^[a-zA-Z0-9._:-]+$/).max(100).optional(), requireEvidence: z.boolean().optional() }),
  z.object({ type: z.literal("output") }),
]);

export const chatGraphSchema = z.object({
  name: z.string().trim().min(1).max(100),
  steps: z.array(step).min(3).max(9).refine((steps) => {
    const types = steps.map((entry) => entry.type);
    return types[0] === "input" && types.at(-1) === "output" &&
      types.at(-2) === "answer" && types.slice(1, -2).every((type) =>
        type === "search" || type === "cognitive" || type === "transform"
      );
  }, "질문 입력으로 시작하고, 모델 답변 뒤에 채팅 출력이 있어야 합니다."),
});

export type ChatGraph = z.infer<typeof chatGraphSchema>;
export const standardChatGraph: ChatGraph = {
  name: "기본 문서 질의",
  steps: [{ type: "input" }, { type: "cognitive" }, { type: "answer", instruction: "" }, { type: "output" }],
};
export const standardChatGraphId = "standard";
