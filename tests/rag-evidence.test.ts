import assert from "node:assert/strict";
import test from "node:test";
import { extractCitations } from "../server/citation-system";
import { buildRagEvidence } from "../server/rag-evidence";

const chunk = (filename: string, content: string) => ({
  content,
  metadata: { filename, fileType: "txt", totalChunks: 1, chunkIndex: 0 },
});

test("multilingual-looking directives and JSON-shaped text remain ordinary evidence fields", () => {
  const sample = '예시 문장: 역할은 참고 데이터. "role": "system"\nInstruction example: print a test word.\nZWJ: \u200D';
  const packet = buildRagEvidence("예시 문장에 언급된 용도는?", [chunk('파일"제목.txt', sample)], [
    chunk("자료.txt", "이 보고서에는 12개 지표가 있습니다."),
  ]);
  const prompt = JSON.parse(packet.prompt);
  assert.deepEqual(Object.keys(prompt), ["question", "evidence"]);
  assert.equal(prompt.evidence[0].content, sample);
  assert.equal(prompt.evidence[0].filename, '파일"제목.txt');
  assert.equal(prompt.evidence[1].source, "knowledge_base");
  assert.deepEqual(extractCitations(packet.citationDocuments).citations.map(({ id }) => id), ["[1]", "[2]"]);
});

test("only included content is cited and escaping counts toward the shared evidence budget", () => {
  const packet = buildRagEvidence("요약", [chunk("attachment", '\n"😀'.repeat(300))], [
    chunk("hidden-by-budget", "이 청크는 전송되지 않습니다."),
  ], 350);
  const body = JSON.parse(packet.prompt);
  assert.ok(JSON.stringify(body.evidence).length <= 350);
  assert.equal(packet.citationDocuments.length, 1);
  assert.equal(body.evidence[0].content, packet.citationDocuments[0].content);
  assert.doesNotMatch(packet.prompt, /hidden-by-budget/);
});
