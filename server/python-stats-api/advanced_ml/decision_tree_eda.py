"""
Decision Tree 기반 EDA(탐색적 데이터 분석) 모듈

변수 중요도 분석과 분할 규칙 추출을 통해 
데이터의 핵심 패턴을 빠르게 파악
"""
import pandas as pd
import numpy as np
from typing import Dict, Any, List, Optional, Tuple
from sklearn.tree import DecisionTreeClassifier, DecisionTreeRegressor, export_text
from sklearn.preprocessing import LabelEncoder
from sklearn.model_selection import train_test_split
from sklearn.metrics import accuracy_score, r2_score
import warnings

warnings.filterwarnings('ignore')


class DecisionTreeEDA:
    """Decision Tree 기반 탐색적 데이터 분석"""
    
    def __init__(self, max_depth: int = 5, min_samples_leaf: int = 10, random_state: int = 42):
        """
        Args:
            max_depth: 트리 최대 깊이 (EDA용으로 얕게 설정)
            min_samples_leaf: 리프 노드 최소 샘플 수
            random_state: 랜덤 시드
        """
        self.max_depth = max_depth
        self.min_samples_leaf = min_samples_leaf
        self.random_state = random_state
        self.model = None
        self.task = None
        self.feature_names = []
        self.label_encoders = {}
        self.target_encoder = None
        self.target_classes = None
        
    def _detect_task(self, y: pd.Series) -> str:
        """타겟 변수 유형에 따라 분류/회귀 결정"""
        if y.dtype == 'object' or y.dtype.name == 'category':
            return 'classification'
        unique_ratio = y.nunique() / len(y)
        if unique_ratio < 0.05 or y.nunique() <= 10:
            return 'classification'
        return 'regression'
    
    def _prepare_data(self, data: pd.DataFrame, target_col: str, 
                      feature_cols: List[str] = None) -> Tuple[pd.DataFrame, pd.Series]:
        """데이터 전처리"""
        df = data.copy()
        
        if feature_cols is None:
            feature_cols = [col for col in df.columns if col != target_col]
        
        df = df[feature_cols + [target_col]].dropna()
        
        if len(df) < 20:
            raise ValueError("샘플 수가 부족합니다 (최소 20개 필요)")
        
        X = df[feature_cols].copy()
        y = df[target_col].copy()
        
        for col in X.select_dtypes(include=['object', 'category']).columns:
            le = LabelEncoder()
            X[col] = le.fit_transform(X[col].astype(str))
            self.label_encoders[col] = le
        
        self.task = self._detect_task(y)
        
        if self.task == 'classification':
            if y.dtype == 'object' or y.dtype.name == 'category':
                self.target_encoder = LabelEncoder()
                self.target_classes = y.unique().tolist()
                y = pd.Series(self.target_encoder.fit_transform(y.astype(str)))
            else:
                self.target_classes = y.unique().tolist()
        
        self.feature_names = feature_cols
        return X, y
    
    def analyze(self, data: pd.DataFrame, target_col: str,
                feature_cols: List[str] = None) -> Dict[str, Any]:
        """
        Decision Tree 기반 EDA 분석 수행
        
        Args:
            data: 분석할 데이터프레임
            target_col: 타겟 변수명
            feature_cols: 분석에 사용할 특성 변수 목록 (None이면 자동 선택)
            
        Returns:
            분석 결과 딕셔너리
        """
        try:
            X, y = self._prepare_data(data, target_col, feature_cols)
            
            X_train, X_test, y_train, y_test = train_test_split(
                X, y, test_size=0.2, random_state=self.random_state
            )
            
            if self.task == 'classification':
                self.model = DecisionTreeClassifier(
                    max_depth=self.max_depth,
                    min_samples_leaf=self.min_samples_leaf,
                    random_state=self.random_state
                )
            else:
                self.model = DecisionTreeRegressor(
                    max_depth=self.max_depth,
                    min_samples_leaf=self.min_samples_leaf,
                    random_state=self.random_state
                )
            
            self.model.fit(X_train, y_train)
            
            y_pred = self.model.predict(X_test)
            if self.task == 'classification':
                score = accuracy_score(y_test, y_pred)
                score_name = "정확도"
            else:
                score = r2_score(y_test, y_pred)
                score_name = "R² 결정계수"
            
            feature_importance = self._get_feature_importance()
            
            decision_rules = self._extract_decision_rules(X)
            
            tree_summary = self._get_tree_summary()
            
            key_insights = self._generate_insights(feature_importance, decision_rules)
            
            return {
                "success": True,
                "analysis_type": "decision_tree_eda",
                "task": self.task,
                "task_korean": "분류" if self.task == 'classification' else "회귀",
                "target_column": target_col,
                "n_features": len(self.feature_names),
                "n_samples": len(data),
                "train_samples": len(X_train),
                "test_samples": len(X_test),
                "performance": {
                    "metric_name": score_name,
                    "score": round(score, 4),
                    "interpretation": self._interpret_score(score)
                },
                "feature_importance": feature_importance,
                "decision_rules": decision_rules,
                "tree_summary": tree_summary,
                "key_insights": key_insights,
                "target_classes": self.target_classes if self.task == 'classification' else None
            }
            
        except Exception as e:
            return {
                "success": False,
                "error": str(e),
                "analysis_type": "decision_tree_eda",
                "task": self.task or "unknown",
                "task_korean": "분류" if self.task == 'classification' else ("회귀" if self.task == 'regression' else "알 수 없음"),
                "feature_importance": [],
                "decision_rules": [],
                "key_insights": []
            }
    
    def _get_feature_importance(self) -> List[Dict[str, Any]]:
        """변수 중요도 추출"""
        importances = self.model.feature_importances_
        
        importance_list = []
        for name, imp in zip(self.feature_names, importances):
            if imp > 0:
                importance_list.append({
                    "feature": name,
                    "importance": round(float(imp), 4),
                    "importance_pct": round(float(imp) * 100, 2),
                    "rank": 0
                })
        
        importance_list.sort(key=lambda x: x['importance'], reverse=True)
        for i, item in enumerate(importance_list):
            item['rank'] = i + 1
        
        return importance_list
    
    def _extract_decision_rules(self, X: pd.DataFrame, max_rules: int = 10) -> List[Dict[str, Any]]:
        """주요 분할 규칙 추출"""
        tree = self.model.tree_
        rules = []
        
        def traverse(node_id, conditions, depth):
            if depth > self.max_depth or len(rules) >= max_rules:
                return
            
            if tree.children_left[node_id] == -1:
                n_samples = tree.n_node_samples[node_id]
                if self.task == 'classification':
                    class_idx = np.argmax(tree.value[node_id])
                    if self.target_encoder:
                        prediction = self.target_encoder.inverse_transform([class_idx])[0]
                    else:
                        prediction = str(class_idx)
                else:
                    prediction = round(float(tree.value[node_id][0][0]), 2)
                
                if conditions and n_samples >= self.min_samples_leaf:
                    rules.append({
                        "conditions": conditions.copy(),
                        "prediction": prediction,
                        "n_samples": int(n_samples),
                        "confidence": round(n_samples / tree.n_node_samples[0], 4)
                    })
                return
            
            feature_idx = tree.feature[node_id]
            threshold = tree.threshold[node_id]
            feature_name = self.feature_names[feature_idx]
            
            left_cond = conditions + [f"{feature_name} <= {round(threshold, 2)}"]
            traverse(tree.children_left[node_id], left_cond, depth + 1)
            
            right_cond = conditions + [f"{feature_name} > {round(threshold, 2)}"]
            traverse(tree.children_right[node_id], right_cond, depth + 1)
        
        traverse(0, [], 0)
        
        rules.sort(key=lambda x: x['n_samples'], reverse=True)
        return rules[:max_rules]
    
    def _get_tree_summary(self) -> Dict[str, Any]:
        """트리 구조 요약"""
        tree = self.model.tree_
        return {
            "n_nodes": int(tree.node_count),
            "max_depth": int(tree.max_depth),
            "n_leaves": int(tree.n_leaves),
            "n_features_used": int(np.sum(tree.feature >= 0))
        }
    
    def _interpret_score(self, score: float) -> str:
        """성능 점수 해석"""
        if self.task == 'classification':
            if score >= 0.9:
                return "매우 높음 - 변수들이 타겟을 잘 설명합니다"
            elif score >= 0.7:
                return "높음 - 변수들이 타겟과 강한 관계가 있습니다"
            elif score >= 0.5:
                return "보통 - 어느 정도 관계가 있습니다"
            else:
                return "낮음 - 추가 분석이 필요합니다"
        else:
            if score >= 0.7:
                return "높음 - 변수들이 타겟 변동의 많은 부분을 설명합니다"
            elif score >= 0.4:
                return "보통 - 일부 관계가 있습니다"
            elif score >= 0:
                return "낮음 - 선형 관계 외 다른 패턴이 있을 수 있습니다"
            else:
                return "음수 - 모델이 평균보다 나쁨, 비선형 관계 가능"
    
    def _generate_insights(self, feature_importance: List[Dict], 
                          decision_rules: List[Dict]) -> List[str]:
        """핵심 인사이트 생성"""
        insights = []
        
        if feature_importance:
            top_feature = feature_importance[0]
            insights.append(
                f"가장 중요한 변수는 '{top_feature['feature']}'입니다 "
                f"(중요도: {top_feature['importance_pct']}%)"
            )
            
            if len(feature_importance) >= 3:
                top3 = [f['feature'] for f in feature_importance[:3]]
                insights.append(
                    f"상위 3개 주요 변수: {', '.join(top3)}"
                )
            
            total_imp = sum(f['importance'] for f in feature_importance[:3])
            if total_imp > 0.8:
                insights.append(
                    "상위 3개 변수가 전체 설명력의 80% 이상을 차지합니다"
                )
        
        if decision_rules:
            top_rule = decision_rules[0]
            rule_text = " AND ".join(top_rule['conditions'])
            insights.append(
                f"주요 분할 규칙: {rule_text} → {top_rule['prediction']} "
                f"({top_rule['n_samples']}개 샘플)"
            )
        
        return insights


def analyze_feature_importance(data: List[Dict[str, Any]], 
                               target_col: str,
                               feature_cols: List[str] = None,
                               max_depth: int = 5) -> Dict[str, Any]:
    """
    변수 중요도 분석 API 함수
    
    Args:
        data: 데이터 리스트 (각 항목이 행)
        target_col: 타겟 변수명
        feature_cols: 분석할 특성 변수 목록
        max_depth: 트리 최대 깊이
        
    Returns:
        분석 결과
    """
    df = pd.DataFrame(data)
    analyzer = DecisionTreeEDA(max_depth=max_depth)
    return analyzer.analyze(df, target_col, feature_cols)
