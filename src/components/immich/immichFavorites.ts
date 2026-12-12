import { toast } from 'react-toastify';
import { useLibraryStore } from '../../store/useLibraryStore';
import { ImageFile } from '../../types/library';
import { setImmichFavorite } from '../../utils/immichApi';
import { useImmichStore } from '../../store/useImmichStore';

const pending = new Set<string>();
const basePath = (path: string) => path.split('?vc=')[0];

export const isImmichImage = (image: Pick<ImageFile, 'immich_favorite'> | undefined) =>
  image?.immich_favorite !== undefined && image?.immich_favorite !== null;

export async function setImmichFavorites(paths: string[], favorite?: boolean) {
  const { imageList, expandedImmichStacks } = useLibraryStore.getState();
  const byPath = new Map(imageList.map((image) => [image.path, image]));
  const images = paths.map((path) => byPath.get(path)).filter((image): image is ImageFile => isImmichImage(image));
  if (images.length === 0) return;
  const key = images.map((image) => image.path).join('\n');
  if (pending.has(key)) return;
  const target = favorite ?? !images.every((image) => image.immich_favorite);
  const refresh = new Set<string>();
  for (const image of images) {
    const parent = image.immich_stack?.parent ?? image.path;
    if (!image.immich_stack) continue;
    refresh.add(parent);
    for (const member of expandedImmichStacks[parent] ?? []) refresh.add(member);
  }
  pending.add(key);
  try {
    const states = await setImmichFavorite(
      images.map((image) => image.path),
      target,
      [...refresh],
    );
    const byBase = new Map(Object.entries(states).map(([path, state]) => [basePath(path), state]));
    useLibraryStore.getState().setLibrary((state) => ({
      imageList: state.imageList.map((image) => {
        const next = byBase.get(basePath(image.path));
        return next === undefined || next === image.immich_favorite ? image : { ...image, immich_favorite: next };
      }),
    }));
    await useImmichStore.getState().loadFavoritesCount();
  } catch (error) {
    console.error('Failed to update Immich favorites:', error);
    toast.error(String(error));
  } finally {
    pending.delete(key);
  }
}
