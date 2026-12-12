import { Heart } from 'lucide-react';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import { setImmichFavorites } from './immichFavorites';

export default function ImmichFavoriteButton({ path, favorite }: { path: string; favorite: boolean }) {
  const { t } = useTranslation();
  const label = favorite ? t('library.items.immichFavoriteRemove') : t('library.items.immichFavoriteAdd');
  return (
    <button
      type="button"
      className={clsx(
        'pointer-events-auto flex items-center justify-center rounded-full shadow-md cursor-pointer select-none touch-manipulation transition-all duration-150 bg-black/60 text-white hover:bg-black/80 h-6 w-6 pointer-coarse:h-8 pointer-coarse:w-8',
        !favorite && 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:hidden',
      )}
      onClick={(event) => {
        event.stopPropagation();
        event.preventDefault();
        void setImmichFavorites([path], !favorite);
      }}
      onPointerDown={(event) => event.stopPropagation()}
      aria-pressed={favorite}
      aria-label={label}
      data-tooltip={label}
    >
      <Heart size={13} className={clsx('shrink-0', favorite && 'fill-current')} />
    </button>
  );
}
