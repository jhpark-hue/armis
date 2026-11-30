import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { chatGraphSchema, standardChatGraph, stepLabels, type ChatGraph } from "@shared/chat-pipeline";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type SavedGraph = { id: string; name: string; steps?: ChatGraph["steps"] };
const endpoint = "/api/language-pipeline/chat-graphs";

export default function ChatPipelineEditor() {
  const [selected, setSelected] = useState("standard");
  const [draft, setDraft] = useState<ChatGraph>(standardChatGraph);
  const [question, setQuestion] = useState("");
  const [status, setStatus] = useState("");
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const { data } = useQuery<{ editable: boolean; defaultId: string; pipelines: SavedGraph[] }>({ queryKey: [endpoint] });
  const canEdit = Boolean(data?.editable && selected !== "standard");

  function select(id: string) {
    setSelected(id);
    setPreview("");
    setStatus("");
    const saved = data?.pipelines.find((item) => item.id === id);
    setDraft(saved?.steps ? { name: saved.name, steps: saved.steps } : { ...standardChatGraph, name: "새 채팅 파이프라인" });
  }

  function modify(index: number, destination?: number) {
    const steps = [...draft.steps];
    const [node] = steps.splice(index, 1);
    if (destination !== undefined) steps.splice(destination, 0, node);
    setDraft({ ...draft, steps });
  }

  async function setDefault(id: string) {
    setBusy(true);
    try {
      await apiRequest(endpoint + "/" + id + "/default", { method: "PUT" });
      await queryClient.invalidateQueries({ queryKey: [endpoint] });
      setStatus(id === "auto" ? "새 대화에 기본 자동 처리를 적용합니다." : "새 대화의 기본 파이프라인으로 적용했습니다.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "기본값 변경에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }

  function updateStep(index: number, step: ChatGraph["steps"][number]) {
    setDraft({ ...draft, steps: draft.steps.map((node, at) => at === index ? step : node) });
  }

  async function submit(previewOnly = false) {
    setStatus("");
    if (previewOnly) setPreview("");
    const parsed = chatGraphSchema.safeParse(draft);
    if (!parsed.success) {
      setStatus(parsed.error.issues[0].message);
      return;
    }
    setBusy(true);
    try {
      const response = await apiRequest(previewOnly ? endpoint + "/preview" : selected === "new" ? endpoint : endpoint + "/" + selected, {
        method: previewOnly || selected === "new" ? "POST" : "PUT",
        body: JSON.stringify(previewOnly ? { graph: parsed.data, question } : parsed.data),
      });
      const result = await response.json();
      if (previewOnly) {
        setPreview(result.answer);
        setStatus(result.completed.map((type: keyof typeof stepLabels) => stepLabels[type]).join(" → "));
      } else {
        setSelected(result.id);
        await queryClient.invalidateQueries({ queryKey: [endpoint] });
        setStatus("저장했습니다. 채팅 상단 파이프라인에서 선택할 수 있습니다.");
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "요청에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>채팅 파이프라인 구성</CardTitle>
        <CardDescription>기본 문서 질의 흐름을 확인하거나, 저장한 흐름을 채팅 상단에서 선택할 수 있습니다.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {(data?.pipelines ?? [{ id: "standard", name: standardChatGraph.name }]).map((item) =>
            <Button key={item.id} onClick={() => select(item.id)} variant={selected === item.id ? "default" : "outline"}>{item.name}</Button>
          )}
          {data?.editable && <Button variant="outline" onClick={() => select("new")}>새 파이프라인</Button>}
        </div>
        {canEdit && <Input aria-label="파이프라인 이름" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />}
        <ol aria-label="실행 순서" className="flex flex-wrap items-start gap-2 rounded-md border bg-muted/30 p-4">
          {draft.steps.map((item, index) => {
            const intermediate = index > 0 && index < draft.steps.length - 2;
            return <li className="flex items-start gap-2" key={index}>
              <div className="w-48 space-y-2 rounded-md border bg-background p-3">
                <p className="font-medium">{stepLabels[item.type]}</p>
                {canEdit && (item.type === "transform" || item.type === "answer") &&
                  <Textarea aria-label={item.type === "transform" ? "변환 규칙" : "답변 지침"} value={item.instruction}
                    onChange={(event) => setDraft({ ...draft, steps: draft.steps.map((node, at) => at === index ? { ...item, instruction: event.target.value } : node) })} />}
                {item.type === "search" && (canEdit || item.mode) && <div className="space-y-2 text-xs">
                  <label className="block">검색 방식
                    <select className="ml-2 rounded border bg-background" value={item.mode ?? "hybrid"} disabled={!canEdit}
                      onChange={(event) => updateStep(index, { ...item, mode: event.target.value === "keyword" ? "keyword" : undefined })}>
                      <option value="hybrid">혼합 검색</option>
                      <option value="keyword">키워드 2-gram</option>
                    </select>
                  </label>
                  {item.mode === "keyword" && <>
                    <label className="block">찾을 조각 수
                      <Input type="number" min={1} max={5} value={item.topK ?? 4} disabled={!canEdit}
                        onChange={(event) => updateStep(index, { ...item, topK: Number(event.target.value) })} />
                    </label>
                    <label className="block">조각 길이(자)
                      <Input type="number" min={100} max={1000} value={item.chunkLength ?? 800} disabled={!canEdit}
                        onChange={(event) => updateStep(index, { ...item, chunkLength: Number(event.target.value) })} />
                    </label>
                  </>}
                </div>}
                {item.type === "answer" && canEdit && <div className="space-y-2 text-xs">
                  <label className="block">모델 이름
                    <Input value={item.model ?? ""} placeholder="자동 선택" onChange={(event) => updateStep(index, { ...item, model: event.target.value || undefined })} />
                  </label>
                  <label><input type="checkbox" className="mr-1" checked={item.requireEvidence === true}
                    onChange={(event) => updateStep(index, { ...item, requireEvidence: event.target.checked })} />문서 근거 필수</label>
                </div>}
                {canEdit && intermediate && <div className="flex flex-wrap gap-1">
                  <Button variant="ghost" size="sm" disabled={index === 1} onClick={() => modify(index, index - 1)}>앞으로</Button>
                  <Button variant="ghost" size="sm" disabled={index === draft.steps.length - 3} onClick={() => modify(index, index + 1)}>뒤로</Button>
                  <Button variant="ghost" size="sm" onClick={() => modify(index)}>제거</Button>
                </div>}
              </div>
              {index + 1 < draft.steps.length && <span aria-hidden="true" className="mt-3 text-muted-foreground">→</span>}
            </li>;
          })}
        </ol>
        {canEdit && <div className="flex flex-wrap gap-2">
          {(["search", "cognitive", "transform"] as const).map((type) =>
            <Button key={type} variant="outline" disabled={draft.steps.length >= 9} onClick={() => setDraft({
              ...draft,
              steps: [...draft.steps.slice(0, -2), type === "transform" ? { type, instruction: "{{question}}" } : { type }, ...draft.steps.slice(-2)],
            })}>+ {stepLabels[type]}</Button>
          )}
          <Button disabled={busy} onClick={() => void submit()}>저장</Button>
        </div>}
        {data?.editable && <div className="flex flex-wrap items-center gap-2">
          {canEdit && selected !== "new" && <Button variant="outline" disabled={busy || data.defaultId === selected}
            onClick={() => void setDefault(selected)}>{data.defaultId === selected ? "새 대화 기본값" : "새 대화 기본으로 설정"}</Button>}
          {data.defaultId !== "auto" && <Button variant="ghost" disabled={busy} onClick={() => void setDefault("auto")}>기본 자동 처리로 되돌리기</Button>}
        </div>}
        {data?.editable && <div className="flex gap-2">
          <Input aria-label="테스트 질문" value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="테스트 질문" />
          <Button variant="outline" disabled={busy || !question.trim()} onClick={() => void submit(true)}>실행</Button>
        </div>}
        {status && <p role="status">{status}</p>}
        {preview && <pre className="whitespace-pre-wrap rounded-md border p-3">{preview}</pre>}
      </CardContent>
    </Card>
  );
}
