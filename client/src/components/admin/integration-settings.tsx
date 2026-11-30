import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Trash2, X, Lightbulb, Database, CheckCircle, XCircle, Loader2, Table2, BookOpen, FileText, Upload, Search, RefreshCw } from "lucide-react";
import { SasIntegrationTab } from "./sas-integration";
import { ApiMonitoring } from "./api-monitoring";
import { RModuleManagement } from "./r-module-management";
import { useQuery } from "@tanstack/react-query";
import type { SasDocument } from "@shared/schema";

interface ApiIntegration {
  id: string;
  name: string;
  apiType: string;
  httpMethod: string;
  url: string;
  authType: string;
  isActive: boolean;
}

interface DbIntegration {
  id: string;
  name: string;
  dbType: string;
  host: string;
  port: string;
  database: string;
  username: string;
  password: string;
  isActive: boolean;
  connectionStatus?: "connected" | "disconnected" | "testing";
  tables?: string[];
}

export function IntegrationSettings() {
  const [activeTab, setActiveTab] = useState("monitoring");
  const [showApiForm, setShowApiForm] = useState(false);
  const [showDbForm, setShowDbForm] = useState(false);

  const [newApiIntegration, setNewApiIntegration] = useState({
    name: "",
    apiType: "REST API",
    httpMethod: "GET",
    url: "",
    authType: "없음 (공개 API)",
  });

  const [newDbIntegration, setNewDbIntegration] = useState({
    name: "",
    dbType: "PostgreSQL",
    host: "localhost",
    port: "5432",
    database: "",
    username: "",
    password: "",
  });
  const [testingConnectionId, setTestingConnectionId] = useState<string | null>(null);

  const [apiIntegrations, setApiIntegrations] = useState<ApiIntegration[]>([
    {
      id: "ollama-api",
      name: "Ollama AI 서버",
      apiType: "REST API",
      httpMethod: "POST",
      url: "http://localhost:11434/api/generate",
      authType: "없음",
      isActive: true,
    },
    {
      id: "python-stats-api",
      name: "Python Stats API",
      apiType: "REST API",
      httpMethod: "POST",
      url: "http://localhost:8000/api/statistics/correlation",
      authType: "없음",
      isActive: true,
    },
    {
      id: "r-stats-api",
      name: "R Stats API",
      apiType: "REST API",
      httpMethod: "POST",
      url: "http://localhost:8787/api/statistics",
      authType: "없음",
      isActive: true,
    },
  ]);

  const [dbIntegrations, setDbIntegrations] = useState<DbIntegration[]>([]);

  const handleAddApiIntegration = () => {
    if (!newApiIntegration.name || !newApiIntegration.url) {
      return;
    }

    const integration: ApiIntegration = {
      id: `api-${Date.now()}`,
      ...newApiIntegration,
      isActive: true,
    };

    setApiIntegrations([...apiIntegrations, integration]);
    setShowApiForm(false);
    setNewApiIntegration({
      name: "",
      apiType: "REST API",
      httpMethod: "GET",
      url: "",
      authType: "없음 (공개 API)",
    });
  };

  const handleToggleApi = (id: string) => {
    setApiIntegrations(apiIntegrations.map((item) =>
      item.id === id ? { ...item, isActive: !item.isActive } : item
    ));
  };

  const handleAddDbIntegration = () => {
    if (!newDbIntegration.name || !newDbIntegration.host || !newDbIntegration.database) {
      return;
    }

    const integration: DbIntegration = {
      id: `db-${Date.now()}`,
      ...newDbIntegration,
      password: "",
      isActive: false,
      connectionStatus: "disconnected",
    };

    setDbIntegrations([...dbIntegrations, integration]);
    setShowDbForm(false);
    setNewDbIntegration({
      name: "",
      dbType: "PostgreSQL",
      host: "localhost",
      port: "5432",
      database: "",
      username: "",
      password: "",
    });
  };

  const handleTestConnection = async (id: string) => {
    setTestingConnectionId(id);
    setDbIntegrations(dbIntegrations.map((item) =>
      item.id === id ? { ...item, connectionStatus: "testing" as const } : item
    ));
    
    // Simulate connection test (실제 구현에서는 API 호출)
    await new Promise(resolve => setTimeout(resolve, 1500));
    
    setDbIntegrations(dbIntegrations.map((item) =>
      item.id === id ? { 
        ...item, 
        connectionStatus: "connected" as const,
        isActive: true,
        tables: ["users", "orders", "products", "categories", "transactions"]
      } : item
    ));
    setTestingConnectionId(null);
  };

  const handleToggleDb = (id: string) => {
    setDbIntegrations(dbIntegrations.map((item) =>
      item.id === id ? { ...item, isActive: !item.isActive } : item
    ));
  };

  const handleDeleteApi = (id: string) => {
    setApiIntegrations(apiIntegrations.filter((item) => item.id !== id));
  };

  const handleDeleteDb = (id: string) => {
    setDbIntegrations(dbIntegrations.filter((item) => item.id !== id));
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold mb-2" data-testid="text-integration-title">외부 시스템 연계 설정</h2>
        <p className="text-sm text-muted-foreground">API 및 데이터베이스 연계를 관리합니다.</p>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="grid w-full grid-cols-6">
          <TabsTrigger value="monitoring" data-testid="tab-api-monitoring">API 모니터링</TabsTrigger>
          <TabsTrigger value="api" data-testid="tab-api-integration">API 연계</TabsTrigger>
          <TabsTrigger value="db" data-testid="tab-db-integration">DB 연계</TabsTrigger>
          <TabsTrigger value="knowledge" data-testid="tab-knowledge-integration">지식베이스</TabsTrigger>
          <TabsTrigger value="sas" data-testid="tab-sas-integration">SAS 연계</TabsTrigger>
          <TabsTrigger value="r-modules" data-testid="tab-r-modules">R 모듈</TabsTrigger>
        </TabsList>

        <TabsContent value="monitoring" className="mt-6">
          <ApiMonitoring />
        </TabsContent>

        <TabsContent value="api" className="mt-6 space-y-6">
          {!showApiForm && (
            <>
              <div className="space-y-4">
                {apiIntegrations.map((integration, index) => (
                  <Card key={integration.id} data-testid={`card-api-${index}`} className={!integration.isActive ? "opacity-60" : ""}>
                    <CardContent className="p-6">
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex-1 space-y-2">
                          <div className="flex items-center gap-2">
                            <h3 className="text-lg font-semibold" data-testid={`text-api-name-${index}`}>
                              {integration.name}
                            </h3>
                            <Badge variant="outline">{integration.apiType}</Badge>
                            <Badge variant={integration.isActive ? "default" : "secondary"}>
                              {integration.isActive ? "활성" : "비활성"}
                            </Badge>
                          </div>
                          
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 text-sm">
                              <span className="text-muted-foreground">HTTP 메소드:</span>
                              <Badge variant="secondary">{integration.httpMethod}</Badge>
                            </div>
                            <div className="flex items-center gap-2 text-sm">
                              <span className="text-muted-foreground">URL:</span>
                              <span className="font-mono text-xs">{integration.url}</span>
                            </div>
                            <div className="flex items-center gap-2 text-sm">
                              <span className="text-muted-foreground">인증:</span>
                              <span>{integration.authType}</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <div className="flex items-center gap-2">
                            <Label htmlFor={`toggle-api-${integration.id}`} className="text-sm text-muted-foreground">
                              {integration.isActive ? "활성" : "비활성"}
                            </Label>
                            <Switch
                              id={`toggle-api-${integration.id}`}
                              checked={integration.isActive}
                              onCheckedChange={() => handleToggleApi(integration.id)}
                              data-testid={`switch-toggle-api-${index}`}
                            />
                          </div>
                          <Button
                            variant="destructive"
                            size="icon"
                            onClick={() => handleDeleteApi(integration.id)}
                            data-testid={`button-delete-api-${index}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>

              <div className="flex gap-2">
                <Button
                  variant="outline"
                  className="flex-1"
                  onClick={() => {
                    setNewApiIntegration({
                      name: "",
                      apiType: "REST API",
                      httpMethod: "GET",
                      url: "",
                      authType: "없음 (공개 API)",
                    });
                    setShowApiForm(true);
                  }}
                  data-testid="button-add-api"
                >
                  <Plus className="mr-2 h-4 w-4" />
                  API 연계 추가
                </Button>
                <Button
                  variant="outline"
                  className="flex-1"
                  onClick={() => {
                    setNewApiIntegration({
                      name: "SAS Viya 서버",
                      apiType: "REST API",
                      httpMethod: "POST",
                      url: "https://your-viya-server.com/cas/actions/",
                      authType: "Bearer Token",
                    });
                    setShowApiForm(true);
                  }}
                  data-testid="button-add-sas-template"
                >
                  <Plus className="mr-2 h-4 w-4" />
                  SAS Viya 템플릿
                </Button>
              </div>
            </>
          )}

          {showApiForm && (
            <Card>
              <CardContent className="p-6">
                <div className="flex items-center justify-between gap-4 mb-6 border-b pb-4">
                  <h2 className="text-xl font-semibold">새 연계 설정 추가</h2>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setShowApiForm(false);
                      setNewApiIntegration({
                        name: "",
                        apiType: "REST API",
                        httpMethod: "GET",
                        url: "",
                        authType: "없음 (공개 API)",
                      });
                    }}
                    data-testid="button-cancel-api"
                  >
                    <X className="mr-2 h-4 w-4" />
                    추가 취소
                  </Button>
                </div>

                <div className="space-y-6">
                  <div className="space-y-2">
                    <Label htmlFor="api-name">연계 이름</Label>
                    <Input
                      id="api-name"
                      value={newApiIntegration.name}
                      onChange={(e) => setNewApiIntegration({ ...newApiIntegration, name: e.target.value })}
                      placeholder="예: Metabase 민원 데이터"
                      autoComplete="off"
                      data-testid="input-api-name"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="api-integration-type">연계 타입</Label>
                    <Input
                      id="api-integration-type"
                      value="API 연계 (Metabase, REST, GraphQL)"
                      disabled
                      data-testid="input-api-integration-type"
                    />
                  </div>

                  <Card className="bg-sky-50 dark:bg-sky-950/20 border-sky-200 dark:border-sky-900">
                    <CardContent className="p-6 space-y-6">
                      <h3 className="text-lg font-semibold text-sky-900 dark:text-sky-100">API 연계 설정</h3>

                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label htmlFor="api-type">API 타입</Label>
                          <Select
                            value={newApiIntegration.apiType}
                            onValueChange={(value) => setNewApiIntegration({ ...newApiIntegration, apiType: value })}
                          >
                            <SelectTrigger id="api-type" data-testid="select-api-type">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="REST API">REST API</SelectItem>
                              <SelectItem value="GraphQL">GraphQL</SelectItem>
                              <SelectItem value="Metabase">Metabase</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="space-y-2">
                          <Label htmlFor="http-method">HTTP 메소드</Label>
                          <Select
                            value={newApiIntegration.httpMethod}
                            onValueChange={(value) => setNewApiIntegration({ ...newApiIntegration, httpMethod: value })}
                          >
                            <SelectTrigger id="http-method" data-testid="select-http-method">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="GET">GET</SelectItem>
                              <SelectItem value="POST">POST</SelectItem>
                              <SelectItem value="PUT">PUT</SelectItem>
                              <SelectItem value="DELETE">DELETE</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="api-url">API URL</Label>
                        <Input
                          id="api-url"
                          value={newApiIntegration.url}
                          onChange={(e) => setNewApiIntegration({ ...newApiIntegration, url: e.target.value })}
                          placeholder="예: http://metabase.example.com/api/public/card/abc123"
                          autoComplete="off"
                          data-testid="input-api-url"
                        />
                        <div className="flex items-start gap-2 text-xs text-sky-700 dark:text-sky-300 mt-2">
                          <Lightbulb className="h-4 w-4 mt-0.5 flex-shrink-0" />
                          <span>Metabase 공유 링크→'설정'→'공개 링크'에서 생성</span>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="auth-type">인증 방식</Label>
                        <Select
                          value={newApiIntegration.authType}
                          onValueChange={(value) => setNewApiIntegration({ ...newApiIntegration, authType: value })}
                        >
                          <SelectTrigger id="auth-type" data-testid="select-auth-type">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="없음 (공개 API)">없음 (공개 API)</SelectItem>
                            <SelectItem value="API Key">API Key</SelectItem>
                            <SelectItem value="Bearer Token">Bearer Token</SelectItem>
                            <SelectItem value="Basic Auth">Basic Auth</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </CardContent>
                  </Card>

                  <Button
                    className="w-full bg-sky-500 hover:bg-sky-600"
                    size="lg"
                    onClick={handleAddApiIntegration}
                    data-testid="button-submit-api"
                  >
                    <Plus className="mr-2 h-4 w-4" />
                    연계 설정 추가
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="db" className="mt-6 space-y-6">
          {!showDbForm && (
            <>
              <div className="space-y-4">
                {dbIntegrations.map((integration, index) => (
                  <Card key={integration.id} data-testid={`card-db-${index}`}>
                    <CardContent className="p-6">
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex-1 space-y-3">
                          <div className="flex items-center gap-2">
                            <Database className="h-5 w-5 text-muted-foreground" />
                            <h3 className="text-lg font-semibold" data-testid={`text-db-name-${index}`}>
                              {integration.name}
                            </h3>
                            <Badge variant="outline">{integration.dbType}</Badge>
                            {integration.connectionStatus === "connected" && (
                              <Badge className="bg-green-500"><CheckCircle className="h-3 w-3 mr-1" />연결됨</Badge>
                            )}
                            {integration.connectionStatus === "disconnected" && (
                              <Badge variant="secondary"><XCircle className="h-3 w-3 mr-1" />미연결</Badge>
                            )}
                            {integration.connectionStatus === "testing" && (
                              <Badge variant="outline"><Loader2 className="h-3 w-3 mr-1 animate-spin" />테스트 중</Badge>
                            )}
                          </div>
                          
                          <div className="grid grid-cols-2 gap-4 text-sm">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="text-muted-foreground">호스트:</span>
                                <span className="font-mono">{integration.host}:{integration.port}</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="text-muted-foreground">데이터베이스:</span>
                                <span>{integration.database}</span>
                              </div>
                            </div>
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="text-muted-foreground">사용자명:</span>
                                <span>{integration.username}</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="text-muted-foreground">비밀번호:</span>
                                <span className="font-mono text-xs">{integration.password}</span>
                              </div>
                            </div>
                          </div>

                          {integration.tables && integration.tables.length > 0 && (
                            <div className="pt-2 border-t">
                              <div className="flex items-center gap-2 mb-2">
                                <Table2 className="h-4 w-4 text-muted-foreground" />
                                <span className="text-sm font-medium">테이블 목록 ({integration.tables.length})</span>
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {integration.tables.slice(0, 8).map((table) => (
                                  <Badge key={table} variant="secondary" className="text-xs">{table}</Badge>
                                ))}
                                {integration.tables.length > 8 && (
                                  <Badge variant="outline" className="text-xs">+{integration.tables.length - 8}개</Badge>
                                )}
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="flex flex-col gap-2">
                          <Switch
                            checked={integration.isActive}
                            onCheckedChange={() => handleToggleDb(integration.id)}
                            data-testid={`switch-db-${index}`}
                          />
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleTestConnection(integration.id)}
                            disabled={testingConnectionId === integration.id}
                            data-testid={`button-test-db-${index}`}
                          >
                            {testingConnectionId === integration.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              "연결 테스트"
                            )}
                          </Button>
                          <Button
                            variant="destructive"
                            size="icon"
                            onClick={() => handleDeleteDb(integration.id)}
                            data-testid={`button-delete-db-${index}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>

              <Button
                variant="outline"
                className="w-full"
                onClick={() => {
                  setNewDbIntegration({
                    name: "",
                    dbType: "PostgreSQL",
                    host: "localhost",
                    port: "5432",
                    database: "",
                    username: "",
                    password: "",
                  });
                  setShowDbForm(true);
                }}
                data-testid="button-add-db"
              >
                <Plus className="mr-2 h-4 w-4" />
                DB 연계 추가
              </Button>
            </>
          )}

          {showDbForm && (
            <Card>
              <CardContent className="p-6">
                <div className="flex items-center justify-between gap-4 mb-6 border-b pb-4">
                  <h2 className="text-xl font-semibold">새 연계 설정 추가</h2>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setShowDbForm(false);
                      setNewDbIntegration({
                        name: "",
                        dbType: "PostgreSQL",
                        host: "localhost",
                        port: "5432",
                        database: "",
                        username: "",
                        password: "",
                      });
                    }}
                    data-testid="button-cancel-db"
                  >
                    <X className="mr-2 h-4 w-4" />
                    추가 취소
                  </Button>
                </div>

                <div className="space-y-6">
                  <div className="space-y-2">
                    <Label htmlFor="db-name">연계 이름</Label>
                    <Input
                      id="db-name"
                      value={newDbIntegration.name}
                      onChange={(e) => setNewDbIntegration({ ...newDbIntegration, name: e.target.value })}
                      placeholder="예: Metabase 인원 데이터"
                      autoComplete="off"
                      data-testid="input-db-name"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="db-integration-type">연계 타입</Label>
                    <Input
                      id="db-integration-type"
                      value="데이터베이스 연계"
                      disabled
                      data-testid="input-db-integration-type"
                    />
                  </div>

                  <Card className="bg-green-50 dark:bg-green-950/20 border-green-200 dark:border-green-900">
                    <CardContent className="p-6 space-y-6">
                      <h3 className="text-lg font-semibold text-green-900 dark:text-green-100">데이터베이스 연계 설정</h3>

                      <div className="space-y-2">
                        <Label htmlFor="db-type">DB 타입</Label>
                        <Select
                          value={newDbIntegration.dbType}
                          onValueChange={(value) => {
                            const ports: Record<string, string> = {
                              PostgreSQL: "5432",
                              MySQL: "3306",
                              MongoDB: "27017",
                              ORACLE: "1521",
                              TIBERO: "8629",
                            };
                            setNewDbIntegration({ 
                              ...newDbIntegration, 
                              dbType: value,
                              port: ports[value] || "5432"
                            });
                          }}
                        >
                          <SelectTrigger id="db-type" data-testid="select-db-type">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="PostgreSQL">PostgreSQL</SelectItem>
                            <SelectItem value="MySQL">MySQL</SelectItem>
                            <SelectItem value="MongoDB">MongoDB</SelectItem>
                            <SelectItem value="ORACLE">ORACLE</SelectItem>
                            <SelectItem value="TIBERO">TIBERO</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="grid grid-cols-3 gap-4">
                        <div className="col-span-2 space-y-2">
                          <Label htmlFor="db-host">호스트</Label>
                          <Input
                            id="db-host"
                            value={newDbIntegration.host}
                            onChange={(e) => setNewDbIntegration({ ...newDbIntegration, host: e.target.value })}
                            placeholder="localhost 또는 IP 주소"
                            autoComplete="off"
                            data-testid="input-db-host"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="db-port">포트</Label>
                          <Input
                            id="db-port"
                            value={newDbIntegration.port}
                            onChange={(e) => setNewDbIntegration({ ...newDbIntegration, port: e.target.value })}
                            placeholder="5432"
                            autoComplete="off"
                            data-testid="input-db-port"
                          />
                        </div>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="db-database">데이터베이스 이름</Label>
                        <Input
                          id="db-database"
                          value={newDbIntegration.database}
                          onChange={(e) => setNewDbIntegration({ ...newDbIntegration, database: e.target.value })}
                          placeholder="mydb"
                          autoComplete="off"
                          data-testid="input-db-database"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label htmlFor="db-username">사용자명</Label>
                          <Input
                            id="db-username"
                            value={newDbIntegration.username}
                            onChange={(e) => setNewDbIntegration({ ...newDbIntegration, username: e.target.value })}
                            placeholder="admin"
                            autoComplete="off"
                            data-testid="input-db-username"
                          />
                        </div>

                        <div className="space-y-2">
                          <Label htmlFor="db-password">비밀번호</Label>
                          <Input
                            id="db-password"
                            type="password"
                            value={newDbIntegration.password}
                            onChange={(e) => setNewDbIntegration({ ...newDbIntegration, password: e.target.value })}
                            placeholder="••••••••"
                            autoComplete="off"
                            data-testid="input-db-password"
                          />
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  <Button
                    className="w-full bg-sky-500 hover:bg-sky-600"
                    size="lg"
                    onClick={handleAddDbIntegration}
                    data-testid="button-submit-db"
                  >
                    <Plus className="mr-2 h-4 w-4" />
                    연계 설정 추가
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="knowledge" className="mt-6">
          <KnowledgeBaseIntegration />
        </TabsContent>

        <TabsContent value="sas" className="mt-6">
          <SasIntegrationTab />
        </TabsContent>

        <TabsContent value="r-modules" className="mt-6">
          <RModuleManagement />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function KnowledgeBaseIntegration() {
  const { data: documents = [], isLoading, refetch } = useQuery<SasDocument[]>({
    queryKey: ["/api/sas/documents"],
  });

  const { data: filters } = useQuery<{ fileTypes: string[]; categories: string[] }>({
    queryKey: ["/api/knowledge/filters"],
  });

  const indexedDocs = documents.filter(d => d.isIndexed);
  const totalSize = documents.reduce((acc, doc) => {
    const sizeMatch = doc.size?.match(/([0-9.]+)\s*(KB|MB|GB)/i);
    if (sizeMatch) {
      const value = parseFloat(sizeMatch[1]);
      const unit = sizeMatch[2].toUpperCase();
      if (unit === 'KB') return acc + value / 1024;
      if (unit === 'MB') return acc + value;
      if (unit === 'GB') return acc + value * 1024;
    }
    return acc;
  }, 0);

  const CATEGORIES = ["매뉴얼", "법령", "지침", "기술자료", "논문"];
  const categoryStats = CATEGORIES.map(cat => ({
    name: cat,
    count: documents.filter(d => d.category === cat).length
  }));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-semibold flex items-center gap-2">
            <BookOpen className="h-5 w-5" />
            지식베이스 연계 현황
          </h3>
          <p className="text-sm text-muted-foreground">
            RAG 기반 지식 검색을 위한 문서 저장소입니다.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()} data-testid="button-refresh-kb">
          <RefreshCw className="h-4 w-4 mr-2" />
          새로고침
        </Button>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <FileText className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm text-muted-foreground">총 문서</span>
            </div>
            <div className="text-2xl font-bold" data-testid="text-kb-total-docs">{documents.length}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <Search className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm text-muted-foreground">인덱싱됨</span>
            </div>
            <div className="text-2xl font-bold text-green-600" data-testid="text-kb-indexed-docs">{indexedDocs.length}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <Upload className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm text-muted-foreground">파일 형식</span>
            </div>
            <div className="text-2xl font-bold" data-testid="text-kb-file-types">{filters?.fileTypes?.length || 0}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <Database className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm text-muted-foreground">총 용량</span>
            </div>
            <div className="text-2xl font-bold" data-testid="text-kb-total-size">{totalSize.toFixed(1)} MB</div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="p-6">
          <h4 className="font-semibold mb-4">카테고리별 문서 현황</h4>
          <div className="grid grid-cols-5 gap-4">
            {categoryStats.map(cat => (
              <div key={cat.name} className="text-center p-3 border rounded-md">
                <div className="text-lg font-bold">{cat.count}</div>
                <div className="text-sm text-muted-foreground">{cat.name}</div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-6">
          <h4 className="font-semibold mb-4">API 엔드포인트</h4>
          <div className="space-y-3">
            <div className="flex items-center justify-between p-3 bg-muted/50 rounded-md">
              <div>
                <Badge variant="outline" className="mr-2">GET</Badge>
                <span className="font-mono text-sm">/api/sas/documents</span>
              </div>
              <span className="text-sm text-muted-foreground">전체 문서 목록</span>
            </div>
            <div className="flex items-center justify-between p-3 bg-muted/50 rounded-md">
              <div>
                <Badge variant="outline" className="mr-2">POST</Badge>
                <span className="font-mono text-sm">/api/sas/documents/upload</span>
              </div>
              <span className="text-sm text-muted-foreground">파일 업로드 (최대 10개, 500MB/파일)</span>
            </div>
            <div className="flex items-center justify-between p-3 bg-muted/50 rounded-md">
              <div>
                <Badge variant="outline" className="mr-2">GET</Badge>
                <span className="font-mono text-sm">/api/knowledge/search</span>
              </div>
              <span className="text-sm text-muted-foreground">시맨틱 검색 (RAG)</span>
            </div>
            <div className="flex items-center justify-between p-3 bg-muted/50 rounded-md">
              <div>
                <Badge variant="outline" className="mr-2">GET</Badge>
                <span className="font-mono text-sm">/api/knowledge/filters</span>
              </div>
              <span className="text-sm text-muted-foreground">필터 옵션 조회</span>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="bg-blue-50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-900">
        <CardContent className="p-6">
          <h4 className="font-semibold text-blue-900 dark:text-blue-100 mb-2">연계 설정 안내</h4>
          <ul className="text-sm text-blue-800 dark:text-blue-200 space-y-1 list-disc list-inside">
            <li>지식베이스는 PostgreSQL + pgvector 기반으로 구성됩니다.</li>
            <li>문서 업로드 시 자동으로 텍스트를 추출하고 RAG 인덱싱을 수행합니다.</li>
            <li>인지검색(Cognitive Search)을 통해 동의어 확장, 오탈자 교정이 적용됩니다.</li>
            <li>하이브리드 검색(키워드 + 시맨틱)으로 정확도 높은 검색 결과를 제공합니다.</li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
