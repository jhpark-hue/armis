import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ExternalLink, Database, BarChart3, Activity, Server, AlertCircle, Plus, Edit2, Trash2, Power } from "lucide-react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { EtlIntegration } from "@shared/schema";
import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useToast } from "@/hooks/use-toast";

const etlFormSchema = z.object({
  name: z.string().min(1, "이름을 입력하세요"),
  serviceType: z.enum(["prometheus", "clickhouse", "grafana", "kafka"], {
    required_error: "서비스 유형을 선택하세요",
  }),
  url: z.string().url("올바른 URL을 입력하세요"),
  username: z.string().optional(),
  password: z.string().optional(),
  description: z.string().optional(),
  isActive: z.boolean().default(true),
});

type EtlFormValues = z.infer<typeof etlFormSchema>;

interface WebUIService {
  name: string;
  url: string;
  icon: typeof Database;
  description: string;
  status: "running" | "stopped" | "unknown";
  credentials?: {
    username: string;
    password: string;
  };
}

export function EtlInfrastructure() {
  const { toast } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingIntegration, setEditingIntegration] = useState<EtlIntegration | null>(null);
  const [changePassword, setChangePassword] = useState(false);
  
  const form = useForm<EtlFormValues>({
    resolver: zodResolver(etlFormSchema),
    defaultValues: {
      name: "",
      serviceType: "prometheus",
      url: "",
      username: "",
      password: "",
      description: "",
      isActive: true,
    },
  });

  const { data: integrations = [], isLoading } = useQuery<EtlIntegration[]>({
    queryKey: ["/api/admin/etl-integrations"],
  });

  const createMutation = useMutation({
    mutationFn: async (data: EtlFormValues) => {
      return await apiRequest("/api/admin/etl-integrations", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/etl-integrations"] });
      toast({
        title: "연계 추가 완료",
        description: "ETL 연계가 성공적으로 추가되었습니다.",
      });
      setDialogOpen(false);
      form.reset();
    },
    onError: () => {
      toast({
        title: "연계 추가 실패",
        description: "ETL 연계 추가 중 오류가 발생했습니다.",
        variant: "destructive",
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<EtlFormValues> }) => {
      return await apiRequest(`/api/admin/etl-integrations/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/etl-integrations"] });
      toast({
        title: "연계 수정 완료",
        description: "ETL 연계가 성공적으로 수정되었습니다.",
      });
      setDialogOpen(false);
      setEditingIntegration(null);
      form.reset();
    },
    onError: () => {
      toast({
        title: "연계 수정 실패",
        description: "ETL 연계 수정 중 오류가 발생했습니다.",
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      return await apiRequest(`/api/admin/etl-integrations/${id}`, {
        method: "DELETE",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/etl-integrations"] });
      toast({
        title: "연계 삭제 완료",
        description: "ETL 연계가 성공적으로 삭제되었습니다.",
      });
    },
    onError: () => {
      toast({
        title: "연계 삭제 실패",
        description: "ETL 연계 삭제 중 오류가 발생했습니다.",
        variant: "destructive",
      });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async (id: string) => {
      return await apiRequest(`/api/admin/etl-integrations/${id}/toggle`, {
        method: "POST",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/etl-integrations"] });
      toast({
        title: "상태 변경 완료",
        description: "ETL 연계 상태가 변경되었습니다.",
      });
    },
    onError: () => {
      toast({
        title: "상태 변경 실패",
        description: "ETL 연계 상태 변경 중 오류가 발생했습니다.",
        variant: "destructive",
      });
    },
  });

  const grafanaEnabled = import.meta.env.VITE_GRAFANA_URL !== undefined;
  const kafkaEnabled = import.meta.env.VITE_KAFKA_UI_URL !== undefined;
  
  const envServices: WebUIService[] = [
    ...(grafanaEnabled ? [{
      name: "Grafana (환경 변수)",
      url: import.meta.env.VITE_GRAFANA_URL || "http://localhost:3000",
      icon: BarChart3,
      description: "실시간 메트릭 대시보드 및 시각화",
      status: "unknown" as const,
      credentials: {
        username: import.meta.env.VITE_GRAFANA_USER || "admin",
        password: ""
      }
    }] : []),
    ...(kafkaEnabled ? [{
      name: "Kafka UI (환경 변수)",
      url: import.meta.env.VITE_KAFKA_UI_URL || "http://localhost:8080",
      icon: Activity,
      description: "Kafka 클러스터 관리 및 토픽 모니터링",
      status: "unknown" as const
    }] : [])
  ];

  const getServiceIcon = (serviceType: string) => {
    switch (serviceType) {
      case "prometheus":
        return Server;
      case "clickhouse":
        return Database;
      case "grafana":
        return BarChart3;
      case "kafka":
        return Activity;
      default:
        return Server;
    }
  };

  const getServiceTypeLabel = (serviceType: string) => {
    switch (serviceType) {
      case "prometheus":
        return "Prometheus";
      case "clickhouse":
        return "ClickHouse";
      case "grafana":
        return "Grafana";
      case "kafka":
        return "Kafka";
      default:
        return serviceType;
    }
  };

  const openUrl = (url: string) => {
    window.open(url, "_blank");
  };

  const handleAdd = () => {
    setEditingIntegration(null);
    setChangePassword(false);
    form.reset({
      name: "",
      serviceType: "prometheus",
      url: "",
      username: "",
      password: "",
      description: "",
      isActive: true,
    });
    setDialogOpen(true);
  };

  const handleEdit = (integration: EtlIntegration) => {
    setEditingIntegration(integration);
    setChangePassword(false);
    form.reset({
      name: integration.name,
      serviceType: integration.serviceType as any,
      url: integration.url,
      username: integration.username || "",
      password: "",
      description: integration.description || "",
      isActive: integration.isActive,
    });
    setDialogOpen(true);
  };

  const handleDelete = (id: string) => {
    if (confirm("정말 이 연계를 삭제하시겠습니까?")) {
      deleteMutation.mutate(id);
    }
  };

  const handleToggle = (id: string) => {
    toggleMutation.mutate(id);
  };

  const onSubmit = (data: EtlFormValues) => {
    if (editingIntegration) {
      const updateData: Partial<EtlFormValues> = { ...data };
      if (!changePassword) {
        delete updateData.password;
      } else if (!updateData.password || updateData.password.trim() === "") {
        delete updateData.password;
      }
      if (!updateData.username || updateData.username.trim() === "") {
        delete updateData.username;
      }
      if (!updateData.description || updateData.description.trim() === "") {
        delete updateData.description;
      }
      updateMutation.mutate({ id: editingIntegration.id, data: updateData });
    } else {
      const createData = { ...data };
      if (!createData.password || createData.password.trim() === "") {
        delete createData.password;
      }
      if (!createData.username || createData.username.trim() === "") {
        delete createData.username;
      }
      if (!createData.description || createData.description.trim() === "") {
        delete createData.description;
      }
      createMutation.mutate(createData);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold mb-2" data-testid="text-etl-title">
            ETL 인프라 관리
          </h2>
          <p className="text-sm text-muted-foreground">
            외부 데이터 파이프라인 및 분석 도구 관리
          </p>
        </div>
        <Button onClick={handleAdd} data-testid="button-add-integration">
          <Plus className="h-4 w-4 mr-2" />
          연계 추가
        </Button>
      </div>

      {isLoading ? (
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground text-center">로딩 중...</p>
          </CardContent>
        </Card>
      ) : integrations.length === 0 && envServices.length === 0 ? (
        <Card data-testid="card-no-services">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <AlertCircle className="h-5 w-5 text-muted-foreground" />
              ETL 인프라 미구성
            </CardTitle>
            <CardDescription>
              현재 ETL 인프라가 구성되지 않았습니다
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              이 애플리케이션은 폐쇄망 환경에서 독립적으로 작동하도록 설계되었습니다.
              "연계 추가" 버튼을 클릭하여 ETL 도구를 구성할 수 있습니다:
            </p>
            <div className="grid gap-3 text-sm">
              <div className="flex items-start gap-2">
                <div className="font-medium min-w-[100px]">Prometheus:</div>
                <div className="text-muted-foreground">
                  시계열 데이터 수집 및 모니터링
                </div>
              </div>
              <div className="flex items-start gap-2">
                <div className="font-medium min-w-[100px]">ClickHouse:</div>
                <div className="text-muted-foreground">
                  고성능 OLAP 데이터베이스
                </div>
              </div>
              <div className="flex items-start gap-2">
                <div className="font-medium min-w-[100px]">Grafana:</div>
                <div className="text-muted-foreground">
                  실시간 메트릭 대시보드 및 시각화
                </div>
              </div>
              <div className="flex items-start gap-2">
                <div className="font-medium min-w-[100px]">Kafka:</div>
                <div className="text-muted-foreground">
                  대용량 데이터 스트리밍 및 이벤트 처리
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          {(integrations.length > 0 || envServices.length > 0) && (
            <Card data-testid="card-architecture-info">
              <CardHeader>
                <CardTitle>구성된 ETL 서비스</CardTitle>
                <CardDescription>
                  현재 환경에서 사용 가능한 데이터 파이프라인 도구
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground">
                  {integrations.length + envServices.length}개의 ETL 서비스가 구성되어 있습니다.
                  각 서비스의 상태를 확인하고 웹 UI를 통해 접근할 수 있습니다.
                </p>
              </CardContent>
            </Card>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            {integrations.map((integration) => {
              const Icon = getServiceIcon(integration.serviceType);
              return (
                <Card key={integration.id} data-testid={`card-integration-${integration.id}`}>
                  <CardHeader className="flex flex-row items-center justify-between gap-4 space-y-0 pb-2">
                    <div className="flex items-center gap-2">
                      <Icon className="h-5 w-5 text-primary" />
                      <CardTitle className="text-base font-semibold">
                        {integration.name}
                      </CardTitle>
                    </div>
                    <Badge variant={integration.isActive ? "default" : "secondary"}>
                      {integration.isActive ? "활성" : "비활성"}
                    </Badge>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-xs">
                        {getServiceTypeLabel(integration.serviceType)}
                      </Badge>
                    </div>
                    
                    {integration.description && (
                      <p className="text-sm text-muted-foreground">
                        {integration.description}
                      </p>
                    )}

                    {integration.username && (
                      <div className="rounded-md bg-muted p-3 space-y-1">
                        <div className="text-xs font-medium text-muted-foreground">
                          접속 정보
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-sm">
                          <div>
                            <span className="text-muted-foreground">사용자:</span>{" "}
                            <code className="font-mono">{integration.username}</code>
                          </div>
                          <div>
                            <span className="text-muted-foreground">비밀번호:</span>{" "}
                            <code className="font-mono text-xs">••••••••</code>
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-2 gap-2">
                      <code className="text-xs text-muted-foreground font-mono truncate flex-1">
                        {integration.url}
                      </code>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openUrl(integration.url)}
                        data-testid={`button-open-${integration.id}`}
                      >
                        <ExternalLink className="h-3 w-3" />
                      </Button>
                    </div>

                    <div className="flex items-center gap-2 pt-2">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleToggle(integration.id)}
                        data-testid={`button-toggle-${integration.id}`}
                      >
                        <Power className="h-3 w-3 mr-1" />
                        {integration.isActive ? "비활성화" : "활성화"}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleEdit(integration)}
                        data-testid={`button-edit-${integration.id}`}
                      >
                        <Edit2 className="h-3 w-3 mr-1" />
                        수정
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDelete(integration.id)}
                        data-testid={`button-delete-${integration.id}`}
                      >
                        <Trash2 className="h-3 w-3 mr-1" />
                        삭제
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}

            {envServices.map((service, index) => (
              <Card key={`env-${index}`} data-testid={`card-env-service-${index}`}>
                <CardHeader className="flex flex-row items-center justify-between gap-4 space-y-0 pb-2">
                  <div className="flex items-center gap-2">
                    <service.icon className="h-5 w-5 text-primary" />
                    <CardTitle className="text-base font-semibold">
                      {service.name}
                    </CardTitle>
                  </div>
                  <Badge variant="outline">환경 변수</Badge>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    {service.description}
                  </p>

                  {service.credentials && (
                    <div className="rounded-md bg-muted p-3 space-y-1">
                      <div className="text-xs font-medium text-muted-foreground">
                        접속 정보
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-sm">
                        <div>
                          <span className="text-muted-foreground">사용자:</span>{" "}
                          <code className="font-mono">{service.credentials.username}</code>
                        </div>
                        <div>
                          <span className="text-muted-foreground">비밀번호:</span>{" "}
                          <code className="font-mono text-xs">
                            {service.credentials.password}
                          </code>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-2">
                    <code className="text-xs text-muted-foreground font-mono">
                      {service.url}
                    </code>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openUrl(service.url)}
                      data-testid={`button-open-env-${index}`}
                    >
                      <ExternalLink className="h-3 w-3 mr-1" />
                      열기
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingIntegration ? "ETL 연계 수정" : "ETL 연계 추가"}
            </DialogTitle>
            <DialogDescription>
              {editingIntegration
                ? "기존 ETL 연계 정보를 수정합니다."
                : "새로운 ETL 서비스 연계를 추가합니다."}
            </DialogDescription>
          </DialogHeader>

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>이름</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="예: Production Prometheus"
                        {...field}
                        data-testid="input-name"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="serviceType"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>서비스 유형</FormLabel>
                    <Select
                      onValueChange={field.onChange}
                      defaultValue={field.value}
                      value={field.value}
                    >
                      <FormControl>
                        <SelectTrigger data-testid="select-service-type">
                          <SelectValue placeholder="서비스 유형 선택" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="prometheus">Prometheus</SelectItem>
                        <SelectItem value="clickhouse">ClickHouse</SelectItem>
                        <SelectItem value="grafana">Grafana</SelectItem>
                        <SelectItem value="kafka">Kafka</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="url"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>URL</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="http://localhost:9090"
                        {...field}
                        data-testid="input-url"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="username"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>사용자명 (선택)</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="admin"
                        {...field}
                        data-testid="input-username"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {editingIntegration && editingIntegration.username ? (
                <div className="space-y-3">
                  <div className="rounded-md bg-muted p-3">
                    <p className="text-sm text-muted-foreground">
                      비밀번호가 설정되어 있습니다
                    </p>
                  </div>
                  <div className="flex items-center space-x-2">
                    <Checkbox
                      id="change-password"
                      checked={changePassword}
                      onCheckedChange={(checked) => setChangePassword(!!checked)}
                      data-testid="checkbox-change-password"
                    />
                    <label
                      htmlFor="change-password"
                      className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                    >
                      비밀번호 변경
                    </label>
                  </div>
                  {changePassword && (
                    <FormField
                      control={form.control}
                      name="password"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>새 비밀번호</FormLabel>
                          <FormControl>
                            <Input
                              type="password"
                              placeholder="새 비밀번호 입력"
                              {...field}
                              data-testid="input-password"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  )}
                </div>
              ) : (
                <FormField
                  control={form.control}
                  name="password"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>비밀번호 (선택)</FormLabel>
                      <FormControl>
                        <Input
                          type="password"
                          placeholder=""
                          {...field}
                          data-testid="input-password"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}

              <FormField
                control={form.control}
                name="description"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>설명 (선택)</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder="이 연계에 대한 설명을 입력하세요"
                        {...field}
                        data-testid="textarea-description"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setDialogOpen(false)}
                  data-testid="button-cancel"
                >
                  취소
                </Button>
                <Button
                  type="submit"
                  disabled={createMutation.isPending || updateMutation.isPending}
                  data-testid="button-submit"
                >
                  {editingIntegration ? "수정" : "추가"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
