import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ServerMonitoring } from "@/components/admin/server-monitoring";
import { ModelManagement } from "@/components/admin/model-management";
import { IntegrationSettings } from "@/components/admin/integration-settings";
import { SasJobManagement } from "@/components/admin/sas-job-management";
import { KnowledgeBase } from "@/components/admin/knowledge-base";
import { AnalysisData } from "@/components/admin/analysis-data";
import { EtlInfrastructure } from "@/components/admin/etl-infrastructure";
import { SearchMonitoring } from "@/components/admin/search-monitoring";
import { ModuleMonitoring } from "@/components/admin/module-monitoring";
import QueryPerformance from "@/components/admin/query-performance";
import JobQueueMonitoring from "@/components/admin/job-queue-monitoring";
import { DocumentTemplateManagement } from "@/components/admin/document-template-management";
import { DocumentTracking } from "@/components/admin/document-tracking";
import { SqlEvaluator } from "@/components/admin/sql-evaluator";
import { ErrorBoundary } from "@/components/error-boundary";

export default function AdminPage() {
  const [activeTab, setActiveTab] = useState("monitoring");

  return (
    <div className="flex h-full w-full flex-col">
      <div className="border-b bg-background">
        <div className="container mx-auto px-6 py-4">
          <h1 className="text-2xl font-semibold" data-testid="text-admin-title">
            관리자 화면
          </h1>
        </div>
      </div>

      <div className="flex-1 overflow-auto">
        <div className="container mx-auto px-6 py-6">
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
            <TabsList className="flex flex-wrap gap-1 h-auto mb-6" data-testid="tabs-admin-menu">
              <TabsTrigger value="monitoring" data-testid="tab-monitoring">
                서버 모니터링
              </TabsTrigger>
              <TabsTrigger value="modules" data-testid="tab-modules">
                모듈 관리
              </TabsTrigger>
              <TabsTrigger value="search-monitoring" data-testid="tab-search-monitoring">
                검색 모니터링
              </TabsTrigger>
              <TabsTrigger value="query-performance" data-testid="tab-query-performance">
                쿼리 성능
              </TabsTrigger>
              <TabsTrigger value="job-queue" data-testid="tab-job-queue">
                작업 큐
              </TabsTrigger>
              <TabsTrigger value="etl" data-testid="tab-etl">
                ETL 인프라
              </TabsTrigger>
              <TabsTrigger value="models" data-testid="tab-models">
                모델관리
              </TabsTrigger>
              <TabsTrigger value="integration" data-testid="tab-integration">
                연계설정
              </TabsTrigger>
              <TabsTrigger value="sas-jobs" data-testid="tab-sas-jobs">
                SAS 작업 관리
              </TabsTrigger>
              <TabsTrigger value="knowledge" data-testid="tab-knowledge">
                지식베이스 관리
              </TabsTrigger>
              <TabsTrigger value="document-tracking" data-testid="tab-document-tracking">
                문서 추적관리
              </TabsTrigger>
              <TabsTrigger value="analysis-data" data-testid="tab-analysis-data">
                분석 데이터
              </TabsTrigger>
              <TabsTrigger value="document-templates" data-testid="tab-document-templates">
                문서 템플릿
              </TabsTrigger>
              <TabsTrigger value="sql-evaluator" data-testid="tab-sql-evaluator">
                SQL 평가
              </TabsTrigger>
            </TabsList>

            <TabsContent value="monitoring" className="mt-0">
              <ErrorBoundary fallbackLabel="서버 모니터링을 불러올 수 없습니다.">
                <ServerMonitoring />
              </ErrorBoundary>
            </TabsContent>

            <TabsContent value="modules" className="mt-0">
              <ErrorBoundary fallbackLabel="모듈 관리를 불러올 수 없습니다.">
                <ModuleMonitoring />
              </ErrorBoundary>
            </TabsContent>

            <TabsContent value="search-monitoring" className="mt-0">
              <ErrorBoundary fallbackLabel="검색 모니터링을 불러올 수 없습니다.">
                <SearchMonitoring />
              </ErrorBoundary>
            </TabsContent>

            <TabsContent value="query-performance" className="mt-0">
              <ErrorBoundary fallbackLabel="쿼리 성능을 불러올 수 없습니다.">
                <QueryPerformance />
              </ErrorBoundary>
            </TabsContent>

            <TabsContent value="job-queue" className="mt-0">
              <ErrorBoundary fallbackLabel="작업 큐를 불러올 수 없습니다.">
                <JobQueueMonitoring />
              </ErrorBoundary>
            </TabsContent>

            <TabsContent value="etl" className="mt-0">
              <ErrorBoundary fallbackLabel="ETL 인프라를 불러올 수 없습니다.">
                <EtlInfrastructure />
              </ErrorBoundary>
            </TabsContent>

            <TabsContent value="models" className="mt-0">
              <ErrorBoundary fallbackLabel="모델 관리를 불러올 수 없습니다.">
                <ModelManagement />
              </ErrorBoundary>
            </TabsContent>

            <TabsContent value="integration" className="mt-0">
              <ErrorBoundary fallbackLabel="연계 설정을 불러올 수 없습니다.">
                <IntegrationSettings />
              </ErrorBoundary>
            </TabsContent>

            <TabsContent value="sas-jobs" className="mt-0">
              <ErrorBoundary fallbackLabel="SAS 작업 관리를 불러올 수 없습니다.">
                <SasJobManagement />
              </ErrorBoundary>
            </TabsContent>

            <TabsContent value="knowledge" className="mt-0">
              <ErrorBoundary fallbackLabel="지식베이스 관리를 불러올 수 없습니다.">
                <KnowledgeBase />
              </ErrorBoundary>
            </TabsContent>

            <TabsContent value="document-tracking" className="mt-0">
              <ErrorBoundary fallbackLabel="문서 추적관리를 불러올 수 없습니다.">
                <DocumentTracking />
              </ErrorBoundary>
            </TabsContent>

            <TabsContent value="analysis-data" className="mt-0">
              <ErrorBoundary fallbackLabel="분석 데이터를 불러올 수 없습니다.">
                <AnalysisData />
              </ErrorBoundary>
            </TabsContent>

            <TabsContent value="document-templates" className="mt-0">
              <ErrorBoundary fallbackLabel="문서 템플릿을 불러올 수 없습니다.">
                <DocumentTemplateManagement />
              </ErrorBoundary>
            </TabsContent>

            <TabsContent value="sql-evaluator" className="mt-0">
              <ErrorBoundary fallbackLabel="SQL 평가를 불러올 수 없습니다.">
                <SqlEvaluator />
              </ErrorBoundary>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  );
}
