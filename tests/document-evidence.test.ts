import assert from "node:assert/strict";
import test from "node:test";
import { filterQuestionEvidence, findHeadOfficePhone, findListedGraphProduct, findTechnicalEvaluationWeight, keywordEvidenceExcerpt, keywordSearchTerms, supportedDocumentAnswer } from "../server/document-evidence";

test("search hints retain the fact and ignore a requested date format", () => {
  const identity = keywordSearchTerms("솔트룩스는 언제 설립되었나요? YYYY-MM-DD로 답하세요.");
  assert.ok(identity.preferred.includes("설립일"));
  assert.ok(!identity.grams.includes("yy"));
  const product = keywordSearchTerms("4대 제품 가운데 그래프 데이터베이스 제품은 무엇인가요?");
  assert.ok(product.preferred.includes("graph db"));
  assert.ok(product.context.includes("4대 제품"));
  const listing = { content: "당사는 Search Cloud, Graph Database One, Data Connect 및 AI Hub 4대 제품을 공급합니다." };
  const question = "4대 제품 가운데 그래프 데이터베이스 제품 이름은 무엇인가요?";
  assert.deepEqual(findListedGraphProduct(question, [listing]), { answer: "Graph Database One", support: listing });
  assert.equal(findListedGraphProduct(question, [listing, { content: listing.content.replace("Database One", "DB Two") }]), undefined);
});

test("evidence must cover the requested year and ordinal in the same passage", () => {
  const passages = [{ content: "2027년 시험 운영" }, { content: "3차년도 금액은 100원" }];
  assert.deepEqual(filterQuestionEvidence("2027년 4차년도 금액은?", passages), []);
  const relevant = { content: "2027년 4 차년도 금액은 300원" };
  assert.deepEqual(filterQuestionEvidence("2027년 4차년도 금액은?", [...passages, relevant]), [relevant]);
});

test("head-office phone comes from the named report's labelled address field only", () => {
  const question = "다온 사업보고서에 기재된 본사 대표 전화번호는 무엇인가요?";
  const office = { source: "다온 사업보고서 (2025.03.15)", content: "본 점 소 재 지 : 서울시 예시로 20 (전 화) 02-1234-5678 (홈페이지) example.com 작 성 책 임 자 (전 화) 02-9876-5432" };
  const unrelated = { source: "다온 파트너 사업보고서", content: "본사 주소 부산 (전 화) 051-222-3333" };
  const separateContact = { source: office.source, content: "작 성 책 임 자 (전 화) 02-9876-5432" };
  assert.deepEqual(findHeadOfficePhone(question, [unrelated, separateContact, office]), { answer: "02-1234-5678", support: office });
  assert.equal(findHeadOfficePhone(question, [unrelated, separateContact]), undefined);
  assert.equal(findHeadOfficePhone(question.replace("기재된 ", "기재된 2031년 기준 "), [office]), undefined);
  assert.equal(findHeadOfficePhone(question, [office, { ...office, content: office.content.replace("02-1234-5678", "02-1111-2222") }]), null);
});

test("an answer needs a copied quote that contains the value", () => {
  const passage = { content: "당사는 1981년 08월 17일에 설립되었습니다." };
  const evaluate = (answer: string, quote: string) =>
    supportedDocumentAnswer(JSON.stringify({ answer, quote }), [passage]);
  assert.deepEqual(evaluate("1981-08-17", passage.content), { answer: "1981-08-17", support: passage });
  assert.equal(evaluate("2000-01-01", passage.content), undefined);
  assert.equal(evaluate("1981-08-17", "없는 문구에 1981년 08월 17일을 추가함"), undefined);
  assert.equal(supportedDocumentAnswer('{"answer":"5","quote":"15개"}', [{ content: "15개" }]), undefined);
  const proposal = { content: "낙찰자 결정방법: 협상에 의한 계약(기술90%, 가격10%). 총금액은 33원." };
  const percentQuestion = "기술평가 비중은 몇 퍼센트?";
  assert.equal(supportedDocumentAnswer('{"answer":"33원","quote":"총금액은 33원"}', [proposal], percentQuestion), undefined);
  assert.equal(supportedDocumentAnswer('{"answer":"90%","quote":"기술90%"}', [proposal], percentQuestion)?.answer, "90%");
  const content = "-".repeat(780) + proposal.content + "-".repeat(180);
  const excerpt = { content: keywordEvidenceExcerpt(content, 800, ["낙찰자 결정"]) };
  assert.equal(excerpt.content.length, 800);
  assert.deepEqual(findTechnicalEvaluationWeight(percentQuestion, [excerpt]), { answer: "90%", support: excerpt });
});
