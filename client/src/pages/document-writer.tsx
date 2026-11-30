import { DocumentGeneration } from "@/components/document-generation";

export default function DocumentWriterPage() {
  return (
    <div className="h-full overflow-auto p-4" data-testid="page-document-writer">
      <DocumentGeneration />
    </div>
  );
}
