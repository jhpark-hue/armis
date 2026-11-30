"""
PostgreSQL External Table Connector for DuckDB
외부 PostgreSQL 데이터베이스 연결 및 쿼리 모듈
"""
import duckdb
from typing import Dict, List, Any, Optional
import logging

logger = logging.getLogger(__name__)

class PostgresConnector:
    """DuckDB를 통한 PostgreSQL 외부 테이블 연결"""
    
    def __init__(self):
        self.connections: Dict[str, Dict[str, Any]] = {}
        self._extension_available = False
        self._extension_error: Optional[str] = None
        self._setup_extension()
    
    def _setup_extension(self):
        """DuckDB postgres_scanner 확장 설치 (오프라인 환경 지원)"""
        try:
            conn = duckdb.connect(':memory:')
            try:
                conn.execute("LOAD postgres")
                self._extension_available = True
                logger.info("postgres_scanner extension loaded (pre-installed)")
            except Exception:
                try:
                    conn.execute("INSTALL postgres")
                    conn.execute("LOAD postgres")
                    self._extension_available = True
                    logger.info("postgres_scanner extension installed and loaded")
                except Exception as install_error:
                    self._extension_error = f"폐쇄망 환경에서는 postgres 확장이 사전 설치되어 있어야 합니다. 오류: {str(install_error)}"
                    logger.warning(f"Failed to install postgres extension (offline mode): {install_error}")
            conn.close()
        except Exception as e:
            self._extension_error = f"DuckDB 초기화 실패: {str(e)}"
            logger.error(f"DuckDB initialization failed: {e}")
    
    def is_available(self) -> Dict[str, Any]:
        """PostgreSQL 연결 기능 사용 가능 여부 확인"""
        return {
            'available': self._extension_available,
            'error': self._extension_error
        }
    
    def add_connection(
        self,
        connection_id: str,
        host: str,
        port: int,
        database: str,
        username: str,
        password: str,
        name: str = ""
    ) -> Dict[str, Any]:
        """
        PostgreSQL 연결 정보 등록
        
        Args:
            connection_id: 고유 연결 ID
            host: PostgreSQL 호스트
            port: 포트 번호
            database: 데이터베이스명
            username: 사용자명
            password: 비밀번호
            name: 연결 표시명
        
        Returns:
            연결 정보 딕셔너리 (민감 정보 제외)
        """
        if not self._extension_available:
            return {
                'id': connection_id,
                'name': name or f"{database}@{host}",
                'host': host,
                'port': port,
                'database': database,
                'username': username,
                'status': 'unavailable',
                'error': self._extension_error or 'PostgreSQL 확장을 사용할 수 없습니다'
            }
        
        connection_string = f"host={host} port={port} dbname={database} user={username} password={password}"
        
        self.connections[connection_id] = {
            'id': connection_id,
            'name': name or f"{database}@{host}",
            'host': host,
            'port': port,
            'database': database,
            'username': username,
            '_connection_string': connection_string,
            'status': 'pending'
        }
        
        if self.test_connection(connection_id):
            self.connections[connection_id]['status'] = 'connected'
        else:
            self.connections[connection_id]['status'] = 'failed'
        
        return self._sanitize_connection(self.connections[connection_id])
    
    def _sanitize_connection(self, conn: Dict[str, Any]) -> Dict[str, Any]:
        """민감 정보를 제외한 연결 정보 반환"""
        return {
            'id': conn.get('id'),
            'name': conn.get('name'),
            'host': conn.get('host'),
            'port': conn.get('port'),
            'database': conn.get('database'),
            'username': conn.get('username'),
            'status': conn.get('status')
        }
    
    def test_connection(self, connection_id: str) -> bool:
        """연결 테스트"""
        if connection_id not in self.connections:
            return False
        
        try:
            conn_info = self.connections[connection_id]
            conn_str = conn_info.get('_connection_string')
            if not conn_str:
                return False
            
            conn = duckdb.connect(':memory:')
            conn.execute("LOAD postgres")
            
            query = f"""
                SELECT * FROM postgres_query(
                    '{conn_str}',
                    'SELECT 1 as test'
                ) LIMIT 1
            """
            conn.execute(query)
            conn.close()
            return True
        except Exception as e:
            logger.error(f"Connection test failed for {connection_id}: {e}")
            return False
    
    def list_tables(self, connection_id: str, schema: str = 'public') -> Dict[str, Any]:
        """
        PostgreSQL 스키마 내 테이블 목록 조회
        
        Args:
            connection_id: 연결 ID
            schema: 스키마명 (기본: public)
        
        Returns:
            테이블 목록 및 메타데이터
        """
        if connection_id not in self.connections:
            return {'success': False, 'error': 'Connection not found'}
        
        try:
            conn_info = self.connections[connection_id]
            conn = duckdb.connect(':memory:')
            conn.execute("LOAD postgres")
            
            conn_str = conn_info.get('_connection_string')
            if not conn_str:
                return {'success': False, 'error': 'Connection string not found'}
            
            query = f"""
                SELECT * FROM postgres_query(
                    '{conn_str}',
                    'SELECT table_name, 
                            pg_size_pretty(pg_total_relation_size(quote_ident(table_name))) as size,
                            (SELECT count(*) FROM information_schema.columns c WHERE c.table_name = t.table_name) as column_count
                     FROM information_schema.tables t 
                     WHERE table_schema = ''{schema}'' AND table_type = ''BASE TABLE'''
                )
            """
            
            result = conn.execute(query).fetchall()
            conn.close()
            
            tables = [
                {
                    'name': row[0],
                    'size': row[1],
                    'column_count': row[2]
                }
                for row in result
            ]
            
            return {
                'success': True,
                'connection_id': connection_id,
                'schema': schema,
                'tables': tables,
                'table_count': len(tables)
            }
        except Exception as e:
            logger.error(f"Failed to list tables: {e}")
            return {'success': False, 'error': str(e)}
    
    def get_table_schema(self, connection_id: str, table_name: str, schema: str = 'public') -> Dict[str, Any]:
        """
        테이블 스키마 조회
        
        Args:
            connection_id: 연결 ID
            table_name: 테이블명
            schema: 스키마명
        
        Returns:
            컬럼 정보 및 메타데이터
        """
        if connection_id not in self.connections:
            return {'success': False, 'error': 'Connection not found'}
        
        try:
            conn_info = self.connections[connection_id]
            conn_str = conn_info.get('_connection_string')
            if not conn_str:
                return {'success': False, 'error': 'Connection string not found'}
            
            conn = duckdb.connect(':memory:')
            conn.execute("LOAD postgres")
            
            query = f"""
                SELECT * FROM postgres_query(
                    '{conn_str}',
                    'SELECT column_name, data_type, is_nullable, column_default
                     FROM information_schema.columns
                     WHERE table_schema = ''{schema}'' AND table_name = ''{table_name}''
                     ORDER BY ordinal_position'
                )
            """
            
            result = conn.execute(query).fetchall()
            conn.close()
            
            columns = [
                {
                    'name': row[0],
                    'data_type': row[1],
                    'nullable': row[2] == 'YES',
                    'default': row[3]
                }
                for row in result
            ]
            
            return {
                'success': True,
                'connection_id': connection_id,
                'table_name': table_name,
                'schema': schema,
                'columns': columns,
                'column_count': len(columns)
            }
        except Exception as e:
            logger.error(f"Failed to get table schema: {e}")
            return {'success': False, 'error': str(e)}
    
    def query_table(
        self,
        connection_id: str,
        table_name: str,
        schema: str = 'public',
        columns: Optional[List[str]] = None,
        limit: int = 100,
        where_clause: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        PostgreSQL 테이블 쿼리
        
        Args:
            connection_id: 연결 ID
            table_name: 테이블명
            schema: 스키마명
            columns: 선택 컬럼 목록 (None = 전체)
            limit: 결과 제한
            where_clause: WHERE 조건절
        
        Returns:
            쿼리 결과
        """
        if connection_id not in self.connections:
            return {'success': False, 'error': 'Connection not found'}
        
        try:
            conn_info = self.connections[connection_id]
            conn_str = conn_info.get('_connection_string')
            if not conn_str:
                return {'success': False, 'error': 'Connection string not found'}
            
            conn = duckdb.connect(':memory:')
            conn.execute("LOAD postgres")
            
            col_str = ', '.join(columns) if columns else '*'
            full_table = f"{schema}.{table_name}"
            
            inner_query = f"SELECT {col_str} FROM {full_table}"
            if where_clause:
                inner_query += f" WHERE {where_clause}"
            inner_query += f" LIMIT {limit}"
            
            inner_query_escaped = inner_query.replace("'", "''")
            
            query = f"""
                SELECT * FROM postgres_query(
                    '{conn_str}',
                    '{inner_query_escaped}'
                )
            """
            
            result = conn.execute(query)
            columns_info = [desc[0] for desc in result.description]
            data = result.fetchall()
            conn.close()
            
            rows = [dict(zip(columns_info, row)) for row in data]
            
            return {
                'success': True,
                'connection_id': connection_id,
                'table_name': table_name,
                'columns': columns_info,
                'data': rows,
                'row_count': len(rows)
            }
        except Exception as e:
            logger.error(f"Failed to query table: {e}")
            return {'success': False, 'error': str(e)}
    
    def import_to_analysis(
        self,
        connection_id: str,
        table_name: str,
        schema: str = 'public',
        sample_size: int = 10000
    ) -> Dict[str, Any]:
        """
        PostgreSQL 테이블을 분석 데이터셋으로 임포트
        
        Args:
            connection_id: 연결 ID
            table_name: 테이블명
            schema: 스키마명
            sample_size: 샘플 크기
        
        Returns:
            임포트된 데이터
        """
        result = self.query_table(
            connection_id=connection_id,
            table_name=table_name,
            schema=schema,
            limit=sample_size
        )
        
        if not result['success']:
            return result
        
        return {
            'success': True,
            'name': f"{table_name} (외부)",
            'source': 'postgresql',
            'connection_id': connection_id,
            'columns': result['columns'],
            'data': result['data'],
            'row_count': len(result['data']),
            'sample_size': sample_size
        }
    
    def remove_connection(self, connection_id: str) -> bool:
        """연결 제거"""
        if connection_id in self.connections:
            del self.connections[connection_id]
            return True
        return False
    
    def get_connections(self) -> List[Dict[str, Any]]:
        """등록된 연결 목록 조회 (민감 정보 제외)"""
        return [
            self._sanitize_connection(conn)
            for conn in self.connections.values()
        ]

postgres_connector = PostgresConnector()
