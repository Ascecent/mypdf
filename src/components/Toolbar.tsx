import {
  ArrowLeft,
  ArrowRight,
  Copy,
  Maximize2,
  Redo2,
  RotateCcw,
  RotateCw,
  Trash2,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { useWorkspace } from "../store/workspaceStore.ts";

type ToolProps = {
  icon: LucideIcon;
  label: string;
  shortcut?: string;
  disabled: boolean;
  showLabel?: boolean;
  onClick: () => void;
};

function Tool({ icon: Icon, label, shortcut, disabled, showLabel, onClick }: ToolProps) {
  return (
    <button
      type="button"
      className="btn-tool shrink-0"
      aria-label={label}
      title={shortcut ? `${label} (${shortcut})` : label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon size={18} />
      {showLabel && <span className="hidden xl:inline">{label}</span>}
    </button>
  );
}

const Divider = () => <span className="mx-1 h-6 w-px shrink-0 bg-line" aria-hidden />;

export function Toolbar({ onPreview }: { onPreview: (id: string) => void }) {
  const s = useWorkspace();
  const none = s.selected.size === 0;
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";

  return (
    <div
      role="toolbar"
      aria-label="Edit pages"
      className="flex min-w-0 items-center gap-0.5 flex-wrap p-1"
    >
      <Tool
        icon={Undo2}
        label="Undo"
        shortcut={`${mod}Z`}
        disabled={!s.past.length}
        onClick={s.undo}
      />
      <Tool
        icon={Redo2}
        label="Redo"
        shortcut={`${mod}Shift+Z`}
        disabled={!s.future.length}
        onClick={s.redo}
      />
      <Divider />
      <Tool
        icon={RotateCcw}
        label="Rotate left"
        shortcut="Shift+R"
        disabled={none}
        onClick={() => s.rotateSelected(-90)}
      />
      <Tool
        icon={RotateCw}
        label="Rotate right"
        shortcut="R"
        showLabel
        disabled={none}
        onClick={() => s.rotateSelected(90)}
      />
      <Tool
        icon={Copy}
        label="Duplicate"
        shortcut={`${mod}D`}
        showLabel
        disabled={none}
        onClick={() => s.duplicateSelected()}
      />
      <Tool
        icon={Trash2}
        label="Delete"
        shortcut="Del"
        showLabel
        disabled={none}
        onClick={() => s.deleteSelected()}
      />
      <Divider />
      <Tool
        icon={ArrowLeft}
        label="Move earlier"
        shortcut="Alt+←"
        disabled={none}
        onClick={() => s.moveSelectedBy(-1)}
      />
      <Tool
        icon={ArrowRight}
        label="Move later"
        shortcut="Alt+→"
        disabled={none}
        onClick={() => s.moveSelectedBy(1)}
      />
      <Tool
        icon={Maximize2}
        label="Preview"
        shortcut="Enter"
        disabled={none}
        onClick={() => {
          const first = s.pages.find((p) => s.selected.has(p.id));
          if (first) onPreview(first.id);
        }}
      />
    </div>
  );
}
