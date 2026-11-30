import { Check, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export interface AIModel {
  id: string;
  name: string;
  description: string;
  capability: string;
}

interface ModelSelectorProps {
  models: AIModel[];
  selectedModel: string;
  onSelectModel: (modelId: string) => void;
}

export function ModelSelector({ models, selectedModel, onSelectModel }: ModelSelectorProps) {
  const currentModel = models.find((m) => m.id === selectedModel);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          className="min-w-48 justify-between gap-2"
          data-testid="button-model-selector"
        >
          <div className="flex flex-col items-start">
            <span className="text-sm font-medium">{currentModel?.name}</span>
            <span className="text-xs text-muted-foreground">{currentModel?.capability}</span>
          </div>
          <ChevronDown className="h-4 w-4 opacity-50" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-64">
        {models.map((model) => (
          <DropdownMenuItem
            key={model.id}
            onClick={() => onSelectModel(model.id)}
            className="flex items-start gap-2 py-3"
            data-testid={`model-option-${model.id}`}
          >
            <Check
              className={cn(
                "mt-0.5 h-4 w-4 shrink-0",
                selectedModel === model.id ? "opacity-100" : "opacity-0"
              )}
            />
            <div className="flex flex-col gap-1">
              <span className="font-medium">{model.name}</span>
              <span className="text-xs text-muted-foreground">{model.description}</span>
              <span className="text-xs text-primary">{model.capability}</span>
            </div>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
