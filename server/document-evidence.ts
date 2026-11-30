export const noDocumentAnswer = "관련 문서에서 질문에 대한 답변 근거를 찾지 못했습니다.";

const graphDatabase = /그래프\s*(?:데이터\s*베이스|db)|\bgraph\s*(?:database|db)\b/i;
const productCount = /\b(\d+)\s*대\s*제품/;

export function keywordSearchTerms(question: string) {
  const text = question.toLowerCase().normalize("NFKC").replace(/\byyyy[-./]mm[-./]dd\b/g, "");
  const tokens = text.match(/[\p{L}\p{N}]+/gu) ?? [];
  const grams = [...new Set(tokens.flatMap((token) => {
    const chars = Array.from(token);
    return chars.slice(0, -1).map((char, index) => char + chars[index + 1]);
  }))].slice(0, 40);
  const preferred = [
    ...(/설립/.test(text) && /언제|일자|날짜|설립일/.test(text) ? ["설립일", "설립 일"] : []),
    ...(graphDatabase.test(text)
      ? ["graph db", "graph database", "그래프 데이터베이스", "그래프데이터베이스"] : []),
    ...(/낙찰자\s*결정/.test(text) ? ["낙찰자 결정", "낙찰자결정"] : []),
  ];
  const productGroup = text.match(productCount)?.[1];
  const context = productGroup ? [`${productGroup}대 제품`, `${productGroup}대제품`] : [];
  return { grams, preferred, context };
}

export function keywordEvidenceExcerpt(content: string, length: number, phrases: string[]) {
  const text = content.toLowerCase();
  const focus = phrases.map((phrase) => text.indexOf(phrase)).find((index) => index >= 0);
  const start = focus === undefined || focus < length * 0.75
    ? 0
    : Math.min(Math.max(0, content.length - length), focus - Math.floor(length / 2));
  return content.slice(start, start + length);
}

export function findListedGraphProduct<T extends { content: string }>(question: string, passages: T[]) {
  const count = question.match(productCount)?.[1];
  if (!count || !graphDatabase.test(question) || !/제품\s*(?:의\s*)?(?:이름|명칭|명)/.test(question)) return undefined;

  const name = "[A-Z][A-Za-z0-9 .&+-]*";
  const list = new RegExp(`(${name}(?:,\\s*${name})+\\s+및\\s+${name})\\s*${count}\\s*대\\s*제품`, "g");
  const products = new Map<string, T>();
  for (const passage of passages) {
    for (const match of passage.content.matchAll(list)) {
      const names = match[1].split(/,\s*|\s+및\s+/).map((item) => item.trim());
      if (names.length !== Number(count)) continue;
      for (const entry of names.filter((item) => /^Graph\s*(?:Database|DB)\b/i.test(item))) {
        products.set(entry, products.get(entry) ?? passage);
      }
    }
  }
  if (products.size !== 1) return undefined;
  const [answer, support] = products.entries().next().value!;
  return { answer, support };
}

export function findTechnicalEvaluationWeight<T extends { content: string }>(question: string, passages: T[]) {
  if (!/기술\s*평가\s*(?:의\s*)?(?:비중|비율)/.test(question)) return undefined;
  const label = /기술\s*평가\s*[:(]?\s*(\d+(?:\.\d+)?)\s*%|기술\s*(\d+(?:\.\d+)?)\s*%\s*[,·/]\s*가격/gu;
  const weights = new Map<string, T>();
  for (const passage of passages) {
    for (const match of passage.content.matchAll(label)) {
      const answer = `${match[1] ?? match[2]}%`;
      weights.set(answer, weights.get(answer) ?? passage);
    }
  }
  if (weights.size !== 1) return undefined;
  const [answer, support] = weights.entries().next().value!;
  return { answer, support };
}

const compact = (value: string) => value.normalize("NFKC").toLowerCase().replace(/\s+/g, "");

export function findHeadOfficePhone<T extends { source: string; content: string }>(question: string, passages: T[]) {
  const lookup = question.trim().match(/^(.+?\s*사업\s*보고서)(?:에\s*기재된|에\s*나온|에서|의)\s*(?:본사|본점)(?:의)?\s*대표\s*전화\s*번호(?:은|는|가|를)?\s*(?:무엇인가요|무엇입니까|어떻게\s*되나요|알려\s*주세요)[?.!]?$/u);
  if (!lookup) return undefined;

  const requestedSource = compact(lookup[1]);
  const officeHeading = /본\s*(?:점|사)\s*(?:의\s*)?(?:소\s*재\s*지|주\s*소)/gu;
  const nextField = /홈\s*페\s*이\s*지|작\s*성\s*책\s*임\s*자|담\s*당\s*자|팩\s*스/u;
  const phoneLabel = /(?:\(\s*전\s*화\s*\)|(?:대표\s*)?전\s*화\s*번\s*호)\s*:?\s*(0\d{1,2}\s*[-–]\s*\d{3,4}\s*[-–]\s*\d{4}|1[568]\d{2}\s*[-–]\s*\d{4})(?!\d)/gu;
  const phones = new Map<string, T>();

  for (const passage of passages) {
    const source = compact(passage.source);
    if (source !== requestedSource && !source.startsWith(`${requestedSource}(`)) continue;

    const text = passage.content.normalize("NFKC");
    for (const heading of text.matchAll(officeHeading)) {
      const start = heading.index + heading[0].length;
      const details = text.slice(start, start + 220).split(nextField, 1)[0];
      for (const match of details.matchAll(phoneLabel)) {
        const phone = match[1].replace(/\s+/g, "").replace(/–/g, "-");
        if (!phones.has(phone)) phones.set(phone, passage);
      }
    }
  }

  if (phones.size > 1) return null;
  const first = phones.entries().next().value;
  if (first) return { answer: first[0], support: first[1] };
}

export function filterQuestionEvidence<T extends { content: string }>(question: string, passages: T[]): T[] {
  const years = [...question.matchAll(/(?<!\d)(\d{4})\s*년/g)].map((match) => match[1]);
  const ordinals = [...question.matchAll(/(?<!\d)(\d+)\s*차\s*년도/g)].map((match) => match[1]);
  return passages.filter(({ content }) => {
    const text = compact(content);
    return years.every((year) => new RegExp(`(?<!\\d)${year}(?:년|[./-])`).test(text)) &&
      ordinals.every((ordinal) => new RegExp(`(?<!\\d)${ordinal}차년도`).test(text));
  });
}

function comparable(value: string) {
  return compact(value)
    .replace(/(\d{4})[년.\/-]0?(\d{1,2})[월.\/-]0?(\d{1,2})일?/g, (_, y, m, d) =>
      y + String(m).padStart(2, "0") + String(d).padStart(2, "0"))
    .replace(/[^\p{L}\p{N}]/gu, "");
}

export function supportedDocumentAnswer<T extends { content: string }>(response: string, passages: T[], question = "") {
  try {
    const payload = JSON.parse(response.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ""));
    if (typeof payload.answer !== "string" || typeof payload.quote !== "string") return undefined;
    const answer = payload.answer.trim();
    const quote = compact(payload.quote);
    const value = comparable(answer.replace(/(?:입니다|이었습니다|였습니다)[.!]?$/, ""));
    if (!quote || !value || answer.length > 300 || payload.quote.length > 800) return undefined;
    const exactNumber = /^\d+$/.test(value) ? new RegExp(`(?<!\\d)${value}(?!\\d)`) : undefined;
    const quotedValue = comparable(payload.quote);
    if (!(exactNumber ? exactNumber.test(quotedValue) : quotedValue.includes(value))) return undefined;
    if (/몇\s*(?:퍼센트|프로|%)/.test(question)) {
      const percent = answer.match(/^\s*(\d+(?:[.]\d+)?)\s*(?:%|퍼센트)?\s*$/)?.[1];
      if (!percent || !quote.match(new RegExp(`(?<![\\d.])${percent.replace(".", "[.]")}(?:%|퍼센트)`))) return undefined;
    }
    const support = passages.find(({ content }) =>
      compact(content).includes(quote));
    return support ? { answer, support } : undefined;
  } catch {
    return undefined;
  }
}
