"""
spaCy 기반 한국어 자연어 처리 분석기

이 모듈은 기존 TextBlob/VADER 감정 분석을 보완하여 더 정교한 한국어 분석을 제공합니다.
"""
import re
from typing import Dict, List, Any, Optional, Tuple
from collections import Counter
import pandas as pd

try:
    import spacy
    from spacy.language import Language
    SPACY_AVAILABLE = True
except ImportError:
    SPACY_AVAILABLE = False


class KoreanNLPAnalyzer:
    """spaCy 기반 한국어 텍스트 분석기"""
    
    def __init__(self, model_name: str = "ko_core_news_sm"):
        """
        Args:
            model_name: spaCy 한국어 모델명 (기본: ko_core_news_sm)
        """
        self.model_name = model_name
        self.nlp: Optional[Language] = None
        self._load_model()
    
    def _load_model(self):
        """spaCy 모델 로드 (실패 시 None)"""
        if not SPACY_AVAILABLE:
            return
        
        try:
            self.nlp = spacy.load(self.model_name)
        except OSError:
            # 모델이 없을 경우 자동 다운로드 시도
            try:
                import subprocess
                subprocess.run(
                    ["python", "-m", "spacy", "download", self.model_name],
                    check=True,
                    capture_output=True
                )
                self.nlp = spacy.load(self.model_name)
            except Exception:
                self.nlp = None
    
    def is_available(self) -> bool:
        """spaCy 모델 사용 가능 여부"""
        return self.nlp is not None
    
    def analyze_text(self, text: str, include_detailed: bool = True) -> Dict[str, Any]:
        """
        텍스트 종합 분석
        
        Args:
            text: 분석할 텍스트
            include_detailed: 상세 분석 포함 여부
        
        Returns:
            분석 결과 딕셔너리
        """
        if not self.is_available():
            return {"error": "spaCy 모델을 사용할 수 없습니다"}
        
        doc = self.nlp(text)
        
        result = {
            "text_length": len(text),
            "sentence_count": len(list(doc.sents)),
            "token_count": len([t for t in doc if not t.is_space]),
            "word_count": len([t for t in doc if not t.is_punct and not t.is_space]),
        }
        
        # 품사 분포
        pos_tags = [token.pos_ for token in doc if not token.is_space]
        pos_counter = Counter(pos_tags)
        result["pos_distribution"] = dict(pos_counter.most_common())
        
        # 형태소 분석 (상위 빈도)
        morphemes = [token.text for token in doc if not token.is_punct and not token.is_space]
        morph_counter = Counter(morphemes)
        result["top_morphemes"] = [
            {"morpheme": m, "count": c} 
            for m, c in morph_counter.most_common(20)
        ]
        
        # 명사 추출
        nouns = [token.text for token in doc if token.pos_ == "NOUN"]
        noun_counter = Counter(nouns)
        result["top_nouns"] = [
            {"noun": n, "count": c} 
            for n, c in noun_counter.most_common(15)
        ]
        
        # 동사 추출
        verbs = [token.text for token in doc if token.pos_ == "VERB"]
        verb_counter = Counter(verbs)
        result["top_verbs"] = [
            {"verb": v, "count": c} 
            for v, c in verb_counter.most_common(10)
        ]
        
        # 개체명 인식 (NER)
        entities = []
        for ent in doc.ents:
            entities.append({
                "text": ent.text,
                "label": ent.label_,
                "start": ent.start_char,
                "end": ent.end_char
            })
        result["entities"] = entities
        result["entity_count"] = len(entities)
        
        # 상세 분석 포함
        if include_detailed:
            result["detailed_tokens"] = [
                {
                    "text": token.text,
                    "pos": token.pos_,
                    "tag": token.tag_,
                    "dep": token.dep_,
                    "lemma": token.lemma_,
                    "is_stop": token.is_stop
                }
                for token in doc if not token.is_space
            ][:100]  # 최대 100개 토큰만
        
        return result
    
    def extract_entities(self, text: str) -> List[Dict[str, Any]]:
        """
        개체명 추출 (NER)
        
        Args:
            text: 분석할 텍스트
        
        Returns:
            개체명 리스트
        """
        if not self.is_available():
            return []
        
        doc = self.nlp(text)
        entities = []
        
        for ent in doc.ents:
            entities.append({
                "text": ent.text,
                "label": ent.label_,
                "start": ent.start_char,
                "end": ent.end_char,
                "description": spacy.explain(ent.label_) or ent.label_
            })
        
        return entities
    
    def extract_keywords(self, text: str, top_n: int = 10) -> List[Dict[str, Any]]:
        """
        키워드 추출 (명사 기반 빈도 분석)
        
        Args:
            text: 분석할 텍스트
            top_n: 추출할 키워드 개수
        
        Returns:
            키워드 리스트 (빈도순)
        """
        if not self.is_available():
            return []
        
        doc = self.nlp(text)
        
        # 명사만 추출 (불용어 제외)
        nouns = [
            token.text 
            for token in doc 
            if token.pos_ == "NOUN" and not token.is_stop and len(token.text) > 1
        ]
        
        # 빈도 계산
        noun_counter = Counter(nouns)
        keywords = [
            {"keyword": n, "count": c, "score": c / len(nouns) if nouns else 0}
            for n, c in noun_counter.most_common(top_n)
        ]
        
        return keywords
    
    def get_pos_statistics(self, text: str) -> Dict[str, Any]:
        """
        품사 통계 분석
        
        Args:
            text: 분석할 텍스트
        
        Returns:
            품사 통계 딕셔너리
        """
        if not self.is_available():
            return {"error": "spaCy 모델을 사용할 수 없습니다"}
        
        doc = self.nlp(text)
        tokens = [t for t in doc if not t.is_space]
        
        if not tokens:
            return {"error": "분석할 토큰이 없습니다"}
        
        # 품사 카운팅
        pos_counter = Counter(token.pos_ for token in tokens)
        total = len(tokens)
        
        pos_stats = {
            "total_tokens": total,
            "unique_pos": len(pos_counter),
            "pos_distribution": [
                {
                    "pos": pos,
                    "count": count,
                    "percentage": round(count / total * 100, 2),
                    "description": spacy.explain(pos) or pos
                }
                for pos, count in pos_counter.most_common()
            ]
        }
        
        # 주요 품사 비율
        pos_stats["noun_ratio"] = round(pos_counter.get("NOUN", 0) / total * 100, 2)
        pos_stats["verb_ratio"] = round(pos_counter.get("VERB", 0) / total * 100, 2)
        pos_stats["adj_ratio"] = round(pos_counter.get("ADJ", 0) / total * 100, 2)
        
        return pos_stats
    
    def analyze_sentences(self, text: str) -> List[Dict[str, Any]]:
        """
        문장별 분석
        
        Args:
            text: 분석할 텍스트
        
        Returns:
            문장별 분석 결과 리스트
        """
        if not self.is_available():
            return []
        
        doc = self.nlp(text)
        sentences = []
        
        for i, sent in enumerate(doc.sents):
            tokens = [t for t in sent if not t.is_space]
            
            sentences.append({
                "index": i,
                "text": sent.text.strip(),
                "length": len(sent.text),
                "token_count": len(tokens),
                "word_count": len([t for t in tokens if not t.is_punct]),
                "has_verb": any(t.pos_ == "VERB" for t in tokens),
                "has_noun": any(t.pos_ == "NOUN" for t in tokens),
            })
        
        return sentences
    
    def batch_analyze(self, texts: List[str], batch_size: int = 100) -> List[Dict[str, Any]]:
        """
        대량 텍스트 배치 분석
        
        Args:
            texts: 텍스트 리스트
            batch_size: 배치 크기
        
        Returns:
            분석 결과 리스트
        """
        if not self.is_available():
            return [{"error": "spaCy 모델을 사용할 수 없습니다"} for _ in texts]
        
        results = []
        
        # spaCy의 pipe 기능으로 배치 처리
        for doc, text in zip(self.nlp.pipe(texts, batch_size=batch_size), texts):
            result = {
                "text_length": len(text),
                "token_count": len([t for t in doc if not t.is_space]),
                "sentence_count": len(list(doc.sents)),
                "entity_count": len(doc.ents),
                "entities": [{"text": e.text, "label": e.label_} for e in doc.ents],
                "top_nouns": [
                    {"noun": n, "count": c}
                    for n, c in Counter(
                        [t.text for t in doc if t.pos_ == "NOUN"]
                    ).most_common(5)
                ]
            }
            results.append(result)
        
        return results
    
    def get_dependency_tree(self, text: str) -> List[Dict[str, Any]]:
        """
        의존 구문 분석 (Dependency Parsing)
        
        Args:
            text: 분석할 텍스트
        
        Returns:
            의존 관계 리스트
        """
        if not self.is_available():
            return []
        
        doc = self.nlp(text)
        dependencies = []
        
        for token in doc:
            if not token.is_space:
                dependencies.append({
                    "token": token.text,
                    "pos": token.pos_,
                    "dep": token.dep_,
                    "head": token.head.text,
                    "head_pos": token.head.pos_,
                    "children": [child.text for child in token.children]
                })
        
        return dependencies
