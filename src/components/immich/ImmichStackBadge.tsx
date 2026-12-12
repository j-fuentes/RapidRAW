import { Layers, X } from 'lucide-react';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import { ImmichStackBadge as StackInfo } from '../../types/library';
import { useLibraryStore } from '../../store/useLibraryStore';
import { toggleImmichStack } from './immichStacks';

export default function ImmichStackBadge({ path, stack }: { path: string; stack: StackInfo }) {
  const { t } = useTranslation();
  const entry = stack.parent ?? path;
  const expanded = useLibraryStore((state) => !!state.expandedImmichStacks[entry]);
  const label = expanded ? t('library.items.immichStackCollapse') : t('library.items.immichStackExpand');
  return (
    <button
      type="button"
      className={clsx(
        'pointer-events-auto flex items-center gap-1 rounded-full shadow-md font-semibold leading-none cursor-pointer select-none touch-manipulation transition-colors duration-150 h-6 px-2 text-[11px] pointer-coarse:h-8 pointer-coarse:px-2.5 pointer-coarse:text-xs',
        expanded ? 'bg-accent text-button-text' : 'bg-black/60 text-white hover:bg-black/80',
      )}
      onClick={(event) => {
        event.stopPropagation();
        event.preventDefault();
        toggleImmichStack(entry);
      }}
      onPointerDown={(event) => event.stopPropagation()}
      aria-expanded={expanded}
      aria-label={label}
      data-tooltip={label}
      data-immich-stack={entry}
    >
      <Layers size={13} className="shrink-0" />
      <span>{stack.count}</span>
      {expanded && <X size={12} className="shrink-0 -mr-0.5" />}
    </button>
  );
}
