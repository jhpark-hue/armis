import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Plus, Trash2, Edit, FileText, ChevronDown, ChevronUp, GripVertical, Power, Upload, Download, X, Loader2, File } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { useRef, useState as useStateRef } from "react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

interface DocumentSection {
  id: string;
  title: string;
  order: number;
  description?: string;
  slotType: 'text' | 'list' | 'table' | 'date' | 'number' | 'select';
  required: boolean;
  referenceKnowledge?: boolean;
  referenceDocumentTracking?: boolean;
}

interface DocumentTemplate {
  id: string;
  name: string;
  description: string;
  category: string;
  sections: DocumentSection[];
  templateFilePath?: string | null;
  templateFileName?: string | null;
  isActive: boolean;
  usageCount: number;
  createdAt: string;
  updatedAt: string;
}

const SLOT_TYPES = [
  { value: 'text', label: '텍스트' },
  { value: 'list', label: '목록' },
  { value: 'table', label: '표' },
  { value: 'date', label: '날짜' },
  { value: 'number', label: '숫자' },
  { value: 'select', label: '선택' },
];

const CATEGORIES = [
  { value: 'report', label: '보고서' },
  { value: 'proposal', label: '제안서' },
  { value: 'minutes', label: '회의록' },
  { value: 'manual', label: '매뉴얼' },
  { value: 'contract', label: '계약서' },
  { value: 'general', label: '일반' },
];

function SectionEditor({ 
  sections, 
  onChange 
}: { 
  sections: DocumentSection[]; 
  onChange: (sections: DocumentSection[]) => void;
}) {
  const [expandedSection, setExpandedSection] = useState<string | null>(null);
  
  const addSection = () => {
    const newSection: DocumentSection = {
      id: `section-${Date.now()}`,
      title: '',
      order: sections.length + 1,
      description: '',
      slotType: 'text',
      required: true,
      referenceKnowledge: false,
      referenceDocumentTracking: false,
    };
    onChange([...sections, newSection]);
    setExpandedSection(newSection.id);
  };
  
  const updateSection = (id: string, updates: Partial<DocumentSection>) => {
    onChange(sections.map(s => s.id === id ? { ...s, ...updates } : s));
  };
  
  const deleteSection = (id: string) => {
    onChange(sections.filter(s => s.id !== id).map((s, i) => ({ ...s, order: i + 1 })));
  };
  
  const moveSection = (id: string, direction: 'up' | 'down') => {
    const index = sections.findIndex(s => s.id === id);
    if (index === -1) return;
    
    const newIndex = direction === 'up' ? index - 1 : index + 1;
    if (newIndex < 0 || newIndex >= sections.length) return;
    
    const newSections = [...sections];
    [newSections[index], newSections[newIndex]] = [newSections[newIndex], newSections[index]];
    onChange(newSections.map((s, i) => ({ ...s, order: i + 1 })));
  };
  
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <Label>목차 구조</Label>
        <Button type="button" size="sm" variant="outline" onClick={addSection} data-testid="button-add-section">
          <Plus className="w-4 h-4 mr-1" />
          섹션 추가
        </Button>
      </div>
      
      {sections.length === 0 && (
        <div className="text-center py-8 text-muted-foreground border border-dashed rounded-md">
          섹션을 추가하여 문서 구조를 정의하세요
        </div>
      )}
      
      <div className="space-y-2">
        {sections.map((section, index) => (
          <Card key={section.id} className="overflow-hidden">
            <div 
              className="flex items-center gap-2 p-3 cursor-pointer hover-elevate"
              onClick={() => setExpandedSection(expandedSection === section.id ? null : section.id)}
              data-testid={`section-header-${index}`}
            >
              <GripVertical className="w-4 h-4 text-muted-foreground" />
              <span className="font-medium flex-1">
                {section.order}. {section.title || '(제목 없음)'}
              </span>
              <Badge variant="secondary">{SLOT_TYPES.find(t => t.value === section.slotType)?.label}</Badge>
              {section.required && <Badge variant="default">필수</Badge>}
              {expandedSection === section.id ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </div>
            
            {expandedSection === section.id && (
              <CardContent className="pt-0 pb-4 space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>섹션 제목</Label>
                    <Input
                      value={section.title}
                      onChange={(e) => updateSection(section.id, { title: e.target.value })}
                      placeholder="예: 1. 개요"
                      data-testid={`input-section-title-${index}`}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>슬롯 유형</Label>
                    <Select 
                      value={section.slotType} 
                      onValueChange={(value) => updateSection(section.id, { slotType: value as any })}
                    >
                      <SelectTrigger data-testid={`select-slot-type-${index}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SLOT_TYPES.map(type => (
                          <SelectItem key={type.value} value={type.value}>{type.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                
                <div className="space-y-2">
                  <Label>설명 (선택)</Label>
                  <Textarea
                    value={section.description || ''}
                    onChange={(e) => updateSection(section.id, { description: e.target.value })}
                    placeholder="이 섹션에 들어갈 내용에 대한 설명"
                    rows={2}
                    data-testid={`input-section-description-${index}`}
                  />
                </div>
                
                <div className="flex items-center gap-4 flex-wrap">
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id={`required-${section.id}`}
                      checked={section.required}
                      onCheckedChange={(checked) => updateSection(section.id, { required: checked === true })}
                      data-testid={`checkbox-required-${index}`}
                    />
                    <Label htmlFor={`required-${section.id}`} className="text-sm cursor-pointer" data-testid={`label-required-${index}`}>
                      필수 항목
                    </Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id={`reference-knowledge-${section.id}`}
                      checked={section.referenceKnowledge || false}
                      onCheckedChange={(checked) => updateSection(section.id, { referenceKnowledge: checked === true })}
                      data-testid={`checkbox-reference-knowledge-${index}`}
                    />
                    <Label htmlFor={`reference-knowledge-${section.id}`} className="text-sm cursor-pointer" data-testid={`label-reference-knowledge-${index}`}>
                      지식베이스 참조
                    </Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id={`reference-document-tracking-${section.id}`}
                      checked={section.referenceDocumentTracking || false}
                      onCheckedChange={(checked) => updateSection(section.id, { referenceDocumentTracking: checked === true })}
                      data-testid={`checkbox-reference-document-tracking-${index}`}
                    />
                    <Label htmlFor={`reference-document-tracking-${section.id}`} className="text-sm cursor-pointer text-red-600 dark:text-red-400" data-testid={`label-reference-document-tracking-${index}`}>
                      문서 추적관리 참조
                    </Label>
                  </div>
                </div>
                
                <div className="flex items-center justify-between pt-2 border-t">
                  <div className="flex gap-2">
                    <Button 
                      type="button"
                      size="sm" 
                      variant="ghost" 
                      onClick={() => moveSection(section.id, 'up')}
                      disabled={index === 0}
                      data-testid={`button-move-up-${index}`}
                    >
                      <ChevronUp className="w-4 h-4" />
                    </Button>
                    <Button 
                      type="button"
                      size="sm" 
                      variant="ghost" 
                      onClick={() => moveSection(section.id, 'down')}
                      disabled={index === sections.length - 1}
                      data-testid={`button-move-down-${index}`}
                    >
                      <ChevronDown className="w-4 h-4" />
                    </Button>
                  </div>
                  <Button 
                    type="button"
                    size="sm" 
                    variant="destructive" 
                    onClick={() => deleteSection(section.id)}
                    data-testid={`button-delete-section-${index}`}
                  >
                    <Trash2 className="w-4 h-4 mr-1" />
                    삭제
                  </Button>
                </div>
              </CardContent>
            )}
          </Card>
        ))}
      </div>
    </div>
  );
}

export function DocumentTemplateManagement() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<DocumentTemplate | null>(null);
  
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    category: 'general',
    sections: [] as DocumentSection[],
    templateFilePath: '' as string | undefined,
    templateFileName: '' as string | undefined,
  });
  
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const createFileInputRef = useRef<HTMLInputElement>(null);
  
  const { data: templates = [], isLoading } = useQuery<DocumentTemplate[]>({
    queryKey: ['/api/admin/document-templates'],
  });
  
  const analyzeFileMutation = useMutation({
    mutationFn: async (file: File) => {
      const formDataObj = new FormData();
      formDataObj.append('file', file);
      
      const response = await fetch('/api/admin/document-templates/analyze-structure', {
        method: 'POST',
        body: formDataObj,
        credentials: 'include',
      });
      
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || '문서 분석 실패');
      }
      
      return response.json();
    },
    onSuccess: (result) => {
      if (result.success && result.analysis) {
        const { title, description, sections } = result.analysis;
        
        setFormData(prev => ({
          ...prev,
          name: prev.name || title || '',
          description: prev.description || description || '',
          sections: sections || [],
          templateFilePath: result.tempFile?.path,
          templateFileName: result.tempFile?.name,
        }));
        
        toast({ title: "문서 구조 분석 완료", description: `${sections?.length || 0}개의 섹션이 발견되었습니다` });
      }
      setIsAnalyzing(false);
    },
    onError: (error: any) => {
      setIsAnalyzing(false);
      toast({ title: "분석 오류", description: error.message, variant: "destructive" });
    },
  });
  
  const handleAnalyzeFile = (file: File) => {
    setIsAnalyzing(true);
    analyzeFileMutation.mutate(file);
  };
  
  const createMutation = useMutation({
    mutationFn: async (data: typeof formData) => {
      const response = await apiRequest('/api/admin/document-templates', {
        method: 'POST',
        body: JSON.stringify({
          name: data.name,
          description: data.description,
          category: data.category,
          sections: data.sections,
          templateFilePath: data.templateFilePath,
          templateFileName: data.templateFileName,
        }),
      });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/document-templates'] });
      setIsCreateOpen(false);
      resetForm();
      toast({ title: "템플릿이 생성되었습니다" });
    },
    onError: (error: any) => {
      toast({ title: "오류", description: error.message, variant: "destructive" });
    },
  });
  
  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<typeof formData> }) => {
      const response = await apiRequest(`/api/admin/document-templates/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/document-templates'] });
      setEditingTemplate(null);
      resetForm();
      toast({ title: "템플릿이 수정되었습니다" });
    },
    onError: (error: any) => {
      toast({ title: "오류", description: error.message, variant: "destructive" });
    },
  });
  
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await apiRequest(`/api/admin/document-templates/${id}`, {
        method: 'DELETE',
      });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/document-templates'] });
      toast({ title: "템플릿이 삭제되었습니다" });
    },
    onError: (error: any) => {
      toast({ title: "오류", description: error.message, variant: "destructive" });
    },
  });
  
  const toggleActiveMutation = useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      const response = await apiRequest(`/api/admin/document-templates/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      });
      return response.json();
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/document-templates'] });
      toast({ title: variables.isActive ? "템플릿이 활성화되었습니다" : "템플릿이 비활성화되었습니다" });
    },
    onError: (error: any) => {
      toast({ title: "오류", description: error.message, variant: "destructive" });
    },
  });
  
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadingTemplateId, setUploadingTemplateId] = useState<string | null>(null);
  
  const uploadFileMutation = useMutation({
    mutationFn: async ({ templateId, file }: { templateId: string; file: File }) => {
      const formData = new FormData();
      formData.append('file', file);
      
      const response = await fetch(`/api/admin/document-templates/${templateId}/upload-file`, {
        method: 'POST',
        body: formData,
        credentials: 'include',
      });
      
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || '파일 업로드 실패');
      }
      
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/document-templates'] });
      setUploadingTemplateId(null);
      toast({ title: "양식 파일이 업로드되었습니다" });
    },
    onError: (error: any) => {
      setUploadingTemplateId(null);
      toast({ title: "오류", description: error.message, variant: "destructive" });
    },
  });
  
  const deleteFileMutation = useMutation({
    mutationFn: async (templateId: string) => {
      const response = await apiRequest(`/api/admin/document-templates/${templateId}/delete-file`, {
        method: 'DELETE',
      });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/document-templates'] });
      toast({ title: "양식 파일이 삭제되었습니다" });
    },
    onError: (error: any) => {
      toast({ title: "오류", description: error.message, variant: "destructive" });
    },
  });
  
  const handleFileUpload = (templateId: string, file: File) => {
    setUploadingTemplateId(templateId);
    uploadFileMutation.mutate({ templateId, file });
  };
  
  const resetForm = () => {
    setFormData({
      name: '',
      description: '',
      category: 'general',
      sections: [],
      templateFilePath: undefined,
      templateFileName: undefined,
    });
    setIsAnalyzing(false);
  };
  
  const openEditDialog = (template: DocumentTemplate) => {
    setEditingTemplate(template);
    setFormData({
      name: template.name,
      description: template.description,
      category: template.category,
      sections: template.sections,
      templateFilePath: template.templateFilePath ?? undefined,
      templateFileName: template.templateFileName ?? undefined,
    });
  };
  
  const handleSubmit = () => {
    if (!formData.name.trim()) {
      toast({ title: "오류", description: "템플릿 이름을 입력하세요", variant: "destructive" });
      return;
    }
    if (formData.sections.length === 0) {
      toast({ title: "오류", description: "최소 하나의 섹션이 필요합니다", variant: "destructive" });
      return;
    }
    
    if (editingTemplate) {
      updateMutation.mutate({ id: editingTemplate.id, data: formData });
    } else {
      createMutation.mutate(formData);
    }
  };
  
  
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle>문서 템플릿 관리</CardTitle>
            <CardDescription>문서 작성을 위한 템플릿과 목차 구조를 정의합니다</CardDescription>
          </div>
          <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
            <DialogTrigger asChild>
              <Button data-testid="button-create-template">
                <Plus className="w-4 h-4 mr-2" />
                새 템플릿
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>새 문서 템플릿 생성</DialogTitle>
                <DialogDescription>양식 파일을 업로드하면 문서 구조를 자동으로 분석합니다</DialogDescription>
              </DialogHeader>
              <div className="space-y-4">
                {/* 양식 파일 업로드 영역 */}
                <div className="p-4 border-2 border-dashed rounded-lg bg-muted/30">
                  <div className="flex flex-col items-center gap-3">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Upload className="w-5 h-5" />
                      <span>양식 파일을 업로드하면 문서 구조를 자동으로 분석합니다</span>
                    </div>
                    
                    {formData.templateFileName ? (
                      <div className="flex items-center gap-2 p-2 bg-background rounded-md border">
                        <File className="w-4 h-4 text-primary" />
                        <span className="text-sm font-medium">{formData.templateFileName}</span>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setFormData(prev => ({
                            ...prev,
                            templateFilePath: undefined,
                            templateFileName: undefined,
                          }))}
                          data-testid="button-remove-uploaded-file"
                        >
                          <X className="w-4 h-4" />
                        </Button>
                      </div>
                    ) : (
                      <>
                        <input
                          ref={createFileInputRef}
                          type="file"
                          accept=".doc,.docx,.ppt,.pptx,.pdf"
                          className="hidden"
                          data-testid="input-create-template-file"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              handleAnalyzeFile(file);
                              e.target.value = '';
                            }
                          }}
                        />
                        <Button
                          variant="outline"
                          onClick={() => createFileInputRef.current?.click()}
                          disabled={isAnalyzing}
                          data-testid="button-upload-template-file"
                        >
                          {isAnalyzing ? (
                            <>
                              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                              문서 구조 분석 중...
                            </>
                          ) : (
                            <>
                              <Upload className="w-4 h-4 mr-2" />
                              양식 파일 업로드 (doc, docx, ppt, pptx, pdf)
                            </>
                          )}
                        </Button>
                      </>
                    )}
                    
                    <p className="text-xs text-muted-foreground text-center">
                      업로드한 양식의 목차와 구조를 분석하여 섹션을 자동으로 생성합니다
                    </p>
                  </div>
                </div>
                
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>템플릿 이름</Label>
                    <Input
                      value={formData.name}
                      onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
                      placeholder="예: 주간업무보고서"
                      data-testid="input-template-name"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>카테고리</Label>
                    <Select 
                      value={formData.category} 
                      onValueChange={(value) => setFormData(prev => ({ ...prev, category: value }))}
                    >
                      <SelectTrigger data-testid="select-category">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {CATEGORIES.map(cat => (
                          <SelectItem key={cat.value} value={cat.value}>{cat.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                
                <div className="space-y-2">
                  <Label>설명</Label>
                  <Textarea
                    value={formData.description}
                    onChange={(e) => setFormData(prev => ({ ...prev, description: e.target.value }))}
                    placeholder="템플릿에 대한 설명"
                    rows={2}
                    data-testid="input-template-description"
                  />
                </div>
                
                <SectionEditor 
                  sections={formData.sections} 
                  onChange={(sections) => setFormData(prev => ({ ...prev, sections }))} 
                />
                
                <div className="flex justify-end gap-2 pt-4">
                  <Button 
                    variant="outline" 
                    onClick={() => {
                      setIsCreateOpen(false);
                      setEditingTemplate(null);
                      resetForm();
                    }}
                    data-testid="button-cancel"
                  >
                    취소
                  </Button>
                  <Button 
                    onClick={handleSubmit}
                    disabled={createMutation.isPending || updateMutation.isPending}
                    data-testid="button-submit"
                  >
                    생성
                  </Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>
        </CardHeader>
        
        <CardContent>
          {isLoading ? (
            <div className="text-center py-8 text-muted-foreground">로딩 중...</div>
          ) : templates.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              등록된 템플릿이 없습니다. 새 템플릿을 생성하세요.
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {templates.map((template) => (
                <Card key={template.id} className="hover-elevate" data-testid={`card-template-${template.id}`}>
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <FileText className="w-5 h-5 text-primary" />
                        <CardTitle className="text-base">{template.name}</CardTitle>
                      </div>
                      <div className="flex items-center gap-2">
                        <Switch
                          checked={template.isActive}
                          onCheckedChange={(checked) => toggleActiveMutation.mutate({ id: template.id, isActive: checked })}
                          disabled={toggleActiveMutation.isPending}
                          data-testid={`switch-active-${template.id}`}
                        />
                        <Badge variant={template.isActive ? "default" : "secondary"}>
                          {template.isActive ? '활성' : '비활성'}
                        </Badge>
                      </div>
                    </div>
                    <CardDescription className="line-clamp-2">{template.description}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex flex-wrap gap-1">
                      <Badge variant="outline">{CATEGORIES.find(c => c.value === template.category)?.label}</Badge>
                      <Badge variant="outline">{template.sections.length}개 섹션</Badge>
                      <Badge variant="outline">사용 {template.usageCount}회</Badge>
                    </div>
                    
                    {/* 양식 파일 영역 */}
                    <div className="p-2 border rounded-md bg-muted/30">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <File className="w-4 h-4 text-muted-foreground shrink-0" />
                          {template.templateFileName ? (
                            <span className="text-sm truncate" title={template.templateFileName}>
                              {template.templateFileName}
                            </span>
                          ) : (
                            <span className="text-sm text-muted-foreground">양식 파일 없음</span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {template.templateFilePath && (
                            <>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7"
                                asChild
                                data-testid={`button-download-file-${template.id}`}
                              >
                                <a href={template.templateFilePath} download={template.templateFileName} target="_blank">
                                  <Download className="w-4 h-4" />
                                </a>
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7 text-destructive hover:text-destructive"
                                onClick={() => {
                                  if (confirm('양식 파일을 삭제하시겠습니까?')) {
                                    deleteFileMutation.mutate(template.id);
                                  }
                                }}
                                disabled={deleteFileMutation.isPending}
                                data-testid={`button-delete-file-${template.id}`}
                              >
                                <X className="w-4 h-4" />
                              </Button>
                            </>
                          )}
                          <input
                            type="file"
                            accept=".doc,.docx,.ppt,.pptx,.pdf"
                            className="hidden"
                            id={`file-upload-${template.id}`}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) {
                                handleFileUpload(template.id, file);
                                e.target.value = '';
                              }
                            }}
                          />
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            onClick={() => document.getElementById(`file-upload-${template.id}`)?.click()}
                            disabled={uploadingTemplateId === template.id}
                            data-testid={`button-upload-file-${template.id}`}
                          >
                            {uploadingTemplateId === template.id ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Upload className="w-4 h-4" />
                            )}
                          </Button>
                        </div>
                      </div>
                    </div>
                    
                    <div className="flex gap-2">
                      <Button 
                        size="sm" 
                        variant="outline" 
                        className="flex-1"
                        onClick={() => openEditDialog(template)}
                        data-testid={`button-edit-${template.id}`}
                      >
                        <Edit className="w-4 h-4 mr-1" />
                        수정
                      </Button>
                      <Button 
                        size="sm" 
                        variant="destructive"
                        onClick={() => {
                          if (confirm('이 템플릿을 삭제하시겠습니까?')) {
                            deleteMutation.mutate(template.id);
                          }
                        }}
                        data-testid={`button-delete-${template.id}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      
      <Dialog open={!!editingTemplate} onOpenChange={(open) => !open && setEditingTemplate(null)}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>템플릿 수정</DialogTitle>
            <DialogDescription>템플릿의 이름, 설명, 섹션을 수정할 수 있습니다</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>템플릿 이름</Label>
                <Input
                  value={formData.name}
                  onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
                  placeholder="예: 주간업무보고서"
                  data-testid="input-template-name-edit"
                />
              </div>
              <div className="space-y-2">
                <Label>카테고리</Label>
                <Select 
                  value={formData.category} 
                  onValueChange={(value) => setFormData(prev => ({ ...prev, category: value }))}
                >
                  <SelectTrigger data-testid="select-category-edit">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map(cat => (
                      <SelectItem key={cat.value} value={cat.value}>{cat.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            
            <div className="space-y-2">
              <Label>설명</Label>
              <Textarea
                value={formData.description}
                onChange={(e) => setFormData(prev => ({ ...prev, description: e.target.value }))}
                placeholder="템플릿에 대한 설명"
                rows={2}
                data-testid="input-template-description-edit"
              />
            </div>
            
            <SectionEditor 
              sections={formData.sections} 
              onChange={(sections) => setFormData(prev => ({ ...prev, sections }))} 
            />
            
            <div className="flex justify-end gap-2 pt-4">
              <Button 
                variant="outline" 
                onClick={() => {
                  setEditingTemplate(null);
                  resetForm();
                }}
                data-testid="button-cancel-edit"
              >
                취소
              </Button>
              <Button 
                onClick={handleSubmit}
                disabled={updateMutation.isPending}
                data-testid="button-submit-edit"
              >
                수정
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
