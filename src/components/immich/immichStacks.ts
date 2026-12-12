import { invoke } from '@tauri-apps/api/core';
import { toast } from 'react-toastify';
import { ImageFile } from '../../types/library';
import { Invokes } from '../../types/invokes';
import { useLibraryStore } from '../../store/useLibraryStore';
import { getImmichStackMembers } from '../../utils/immichApi';

const loading = new Set<string>();

const insertAfter = (list: ImageFile[], path: string, members: ImageFile[]) => {
  const index = list.findIndex((image) => image.path === path);
  if (index < 0) return list;
  const present = new Set(list.map((image) => image.path));
  const fresh = members.filter((member) => !present.has(member.path));
  return [...list.slice(0, index + 1), ...fresh, ...list.slice(index + 1)];
};

const loadExif = (members: ImageFile[]) => {
  const paths = members.map((member) => member.path);
  if (paths.length === 0) return;
  invoke<Record<string, Record<string, string>>>(Invokes.ReadExifForPaths, { paths })
    .then((exif) =>
      useLibraryStore.getState().setLibrary((state) => ({ exifByPath: { ...state.exifByPath, ...exif } })),
    )
    .catch((error) => console.error('Failed to read Immich stack EXIF:', error));
};

export function collapseImmichStack(path: string) {
  useLibraryStore.getState().setLibrary((state) => {
    const members = new Set(state.expandedImmichStacks[path] ?? []);
    const { [path]: _collapsed, ...expanded } = state.expandedImmichStacks;
    return {
      expandedImmichStacks: expanded,
      imageList: state.imageList.filter((image) => !members.has(image.path)),
      multiSelectedPaths: state.multiSelectedPaths.filter((member) => !members.has(member)),
      libraryActivePath:
        state.libraryActivePath && members.has(state.libraryActivePath) ? path : state.libraryActivePath,
    };
  });
}

export async function expandImmichStack(path: string) {
  if (loading.has(path) || useLibraryStore.getState().expandedImmichStacks[path]) return;
  loading.add(path);
  try {
    const members = await getImmichStackMembers(path);
    useLibraryStore.getState().setLibrary((state) => {
      if (!state.imageList.some((image) => image.path === path)) return {};
      return {
        imageList: insertAfter(state.imageList, path, members),
        imageRatings: {
          ...state.imageRatings,
          ...Object.fromEntries(members.map((member) => [member.path, member.rating ?? 0])),
        },
        expandedImmichStacks: {
          ...state.expandedImmichStacks,
          [path]: members.map((member) => member.path),
        },
      };
    });
    loadExif(members);
  } catch (error) {
    console.error('Failed to expand Immich stack:', error);
    toast.error(String(error));
  } finally {
    loading.delete(path);
  }
}

export function toggleImmichStack(path: string) {
  if (useLibraryStore.getState().expandedImmichStacks[path]) collapseImmichStack(path);
  else return expandImmichStack(path);
}

export async function withExpandedImmichStacks(files: ImageFile[], keepExpanded: boolean) {
  const state = useLibraryStore.getState();
  const wanted = keepExpanded ? Object.keys(state.expandedImmichStacks) : [];
  const expanded: Record<string, string[]> = {};
  let list = files;
  const allMembers: ImageFile[] = [];
  for (const path of wanted) {
    if (!files.some((file) => file.path === path)) continue;
    try {
      const members = await getImmichStackMembers(path);
      list = insertAfter(list, path, members);
      expanded[path] = members.map((member) => member.path);
      allMembers.push(...members);
    } catch (error) {
      console.error('Failed to keep Immich stack expanded:', error);
    }
  }
  state.setLibrary({ expandedImmichStacks: expanded });
  loadExif(allMembers);
  return list;
}

export function placeImmichStackMembers(list: ImageFile[], expanded: Record<string, string[]>) {
  const entries = Object.keys(expanded);
  if (entries.length === 0) return list;
  const listed = new Set(list.map((image) => image.path));
  const byPath = new Map(list.map((image) => [image.path, image]));
  const placed = new Set(entries.filter((entry) => listed.has(entry)).flatMap((entry) => expanded[entry]));
  if (placed.size === 0) return list;
  const result: ImageFile[] = [];
  for (const image of list) {
    if (placed.has(image.path)) continue;
    result.push(image);
    for (const member of expanded[image.path] ?? []) {
      const file = byPath.get(member);
      if (file) result.push(file);
    }
  }
  return result;
}
