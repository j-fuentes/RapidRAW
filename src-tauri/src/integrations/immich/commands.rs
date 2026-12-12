use serde::Serialize;
use serde_json::json;
use std::collections::HashMap;
use std::path::Path;
use tauri::AppHandle;

use super::client::{Album, ImmichClient, TimelineMonth};
use super::config::{self, ApiKeyInfo};
use super::media::{self, LinkedMedia, MediaRef, Original};
use super::{MIN_VERSION, files, registry, reset_session, resolve, session, sync};
use crate::library::listing::ImageFile;

#[tauri::command]
pub async fn immich_media_refs(paths: Vec<String>, app_handle: AppHandle) -> Vec<Option<MediaRef>> {
    media::refs(&app_handle, &paths)
}

#[tauri::command]
pub async fn immich_link_media(
    media: Vec<LinkedMedia>,
    app_handle: AppHandle,
) -> Vec<Option<Original>> {
    media::link(&app_handle, &media)
}

#[tauri::command]
pub fn immich_cancel_download(path: String) {
    files::cancel_download(Path::new(&path));
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionInfo {
    pub version: String,
    pub user_name: String,
    pub user_email: String,
}

#[tauri::command]
pub fn immich_get_api_key(app_handle: AppHandle) -> ApiKeyInfo {
    config::load_api_key(&app_handle)
}

#[tauri::command]
pub fn immich_set_api_key(api_key: String, app_handle: AppHandle) -> Result<ApiKeyInfo, String> {
    let info = config::save_api_key(&app_handle, &api_key)?;
    reset_session(true);
    Ok(info)
}

#[tauri::command]
pub async fn immich_test_connection(
    server_url: String,
    api_key: String,
) -> Result<ConnectionInfo, String> {
    let client = ImmichClient::new(&server_url, &api_key)?;
    let version = client.version_numbers().await?;
    let version_text = format!("{}.{}.{}", version.0, version.1, version.2);
    if version < MIN_VERSION {
        return Err(format!(
            "Immich {version_text} is too old. RapidRAW needs Immich {}.{}.{} or newer.",
            MIN_VERSION.0, MIN_VERSION.1, MIN_VERSION.2
        ));
    }
    let user = client.me().await?;
    Ok(ConnectionInfo {
        version: version_text,
        user_name: user.name,
        user_email: user.email,
    })
}

#[tauri::command]
pub async fn immich_list_albums(app_handle: AppHandle) -> Result<Vec<Album>, String> {
    let session = session(&app_handle)?;
    let mut albums = session.client.albums().await?;
    albums.sort_by_key(|a| a.album_name.to_lowercase());
    Ok(albums)
}

#[tauri::command]
pub async fn immich_create_album(app_handle: AppHandle, name: String) -> Result<Album, String> {
    let session = session(&app_handle)?;
    session.client.create_album(name.trim()).await
}

#[tauri::command]
pub async fn immich_timeline(app_handle: AppHandle) -> Result<Vec<TimelineMonth>, String> {
    session(&app_handle)?.client.timeline_months().await
}

#[tauri::command]
pub async fn immich_favorites_count(app_handle: AppHandle) -> Result<u64, String> {
    session(&app_handle)?
        .client
        .count(json!({ "type": "IMAGE", "isFavorite": true }))
        .await
}

#[tauri::command]
pub async fn immich_set_favorite(
    paths: Vec<String>,
    favorite: bool,
    refresh: Vec<String>,
    app_handle: AppHandle,
) -> Result<HashMap<String, bool>, String> {
    let session = session(&app_handle)?;
    let mut ids = Vec::new();
    for path in &paths {
        let (source, _) = crate::library::sidecars::parse_virtual_path(path);
        let entry = registry::get(&source).ok_or("This image is not in Immich.")?;
        if favorite {
            ids.push(entry.listed_asset_id);
        } else if let Some(stack) = session.client.stack_of(&entry.listed_asset_id).await? {
            ids.extend(
                stack
                    .assets
                    .into_iter()
                    .filter(|asset| asset.is_favorite)
                    .map(|asset| asset.id),
            );
        } else {
            let asset = session.client.asset(&entry.listed_asset_id).await?;
            if asset.is_favorite {
                ids.push(asset.id);
            }
        }
    }
    ids.sort();
    ids.dedup();
    if !ids.is_empty() {
        session.client.set_favorite(&ids, favorite).await?;
    }

    let mut states = HashMap::new();
    for path in paths.iter().chain(refresh.iter()) {
        let (source, _) = crate::library::sidecars::parse_virtual_path(path);
        let Some(entry) = registry::get(&source) else {
            continue;
        };
        let is_favorite = match session.client.stack_of(&entry.listed_asset_id).await? {
            Some(stack) => stack.assets.iter().any(|asset| asset.is_favorite),
            None => {
                session
                    .client
                    .asset(&entry.listed_asset_id)
                    .await?
                    .is_favorite
            }
        };
        states.insert(path.clone(), is_favorite);
    }
    Ok(states)
}

#[tauri::command]
pub fn immich_prepare_export(
    album: String,
    with_original: bool,
    replace_original: bool,
    app_handle: AppHandle,
) -> Result<String, String> {
    super::uploads::prepare_export(&app_handle, &album, with_original, replace_original)
        .map(|folder| folder.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn immich_remove_from_album(
    album_id: String,
    paths: Vec<String>,
    app_handle: AppHandle,
) -> Result<(), String> {
    let session = session(&app_handle)?;
    let ids: Vec<String> = paths
        .iter()
        .filter(|path| !path.contains("?vc="))
        .filter_map(|path| {
            registry::get(&crate::library::sidecars::parse_virtual_path(path).0)
                .map(|entry| entry.listed_asset_id)
        })
        .collect();
    if ids.is_empty() {
        return Ok(());
    }
    session.client.remove_from_album(&album_id, &ids).await
}

#[tauri::command]
pub async fn immich_flush(app_handle: AppHandle) -> sync::SyncStatus {
    if let Some(session) = super::current_session() {
        let _ = tokio::time::timeout(
            std::time::Duration::from_secs(8),
            sync::send_unsent(&app_handle, &session),
        )
        .await;
    }
    sync::status()
}

#[tauri::command]
pub fn immich_sync_status() -> sync::SyncStatus {
    sync::status()
}

#[tauri::command]
pub async fn immich_get_images(
    filter: resolve::Filter,
    app_handle: AppHandle,
) -> Result<Vec<ImageFile>, String> {
    let session = session(&app_handle)?;
    let resolved = resolve::listing(&session.client, &filter, &session.cache_dir).await?;

    let mut local_paths = Vec::new();
    let mut placeholders = Vec::new();
    let mut favorites = HashMap::new();
    let mut stacks = HashMap::new();
    for item in resolved {
        let path = item.path.to_string_lossy().into_owned();
        favorites.insert(path.clone(), item.is_favorite);
        if let Some(stack) = item.immich_stack.clone() {
            stacks.insert(path.clone(), stack);
        }
        if item.path.exists() {
            local_paths.extend(virtual_copies(&item.path));
            local_paths.push(path);
        } else {
            let mut placeholder = placeholder_file(&path, item.file_modified_at.as_deref());
            placeholder.immich_favorite = Some(item.is_favorite);
            placeholder.immich_stack = item.immich_stack;
            placeholders.push(placeholder);
        }
        registry::insert(item.path, item.image);
    }

    let mut files =
        crate::library::albums::get_album_images(local_paths, app_handle.clone()).await?;
    for file in &mut files {
        let path = file.path.split("?vc=").next().unwrap_or(&file.path);
        file.immich_favorite = favorites.get(path).copied();
        file.immich_stack = stacks.get(path).cloned();
    }
    files.extend(placeholders);
    Ok(files)
}

#[tauri::command]
pub async fn immich_stack_members(
    path: String,
    app_handle: AppHandle,
) -> Result<Vec<ImageFile>, String> {
    let (parent, _) = crate::library::sidecars::parse_virtual_path(&path);
    let parent_image = registry::get(&parent).ok_or("This image is not in Immich.")?;
    let session = session(&app_handle)?;
    let stack = session
        .client
        .stack_of(&parent_image.listed_asset_id)
        .await?
        .ok_or("This image is not part of an Immich stack.")?;
    let parent_path = parent.to_string_lossy().into_owned();
    let count = stack
        .assets
        .iter()
        .filter(|asset| !asset.is_trashed && asset.kind == "IMAGE")
        .count();
    let mut local_paths = Vec::new();
    let mut placeholders = Vec::new();
    let mut info = HashMap::new();
    for asset in stack
        .assets
        .iter()
        .filter(|asset| !asset.is_trashed && asset.kind == "IMAGE")
    {
        let member_path = resolve::cache_path(asset, &session.cache_dir);
        if member_path == parent || !crate::decode::formats::is_supported_image_file(&member_path) {
            continue;
        }
        let member = member_path.to_string_lossy().into_owned();
        let image = registry::RemoteImage {
            asset_id: asset.id.clone(),
            listed_asset_id: asset.id.clone(),
            album_id: parent_image.album_id.clone(),
        };
        registry::insert(member_path.clone(), image);
        info.insert(
            member.clone(),
            (asset.is_favorite, asset.id == stack.primary_asset_id),
        );
        if member_path.exists() {
            local_paths.push(member);
        } else {
            let mut placeholder = placeholder_file(&member, asset.file_modified_at.as_deref());
            placeholder.immich_favorite = Some(asset.is_favorite);
            placeholder.immich_stack = Some(crate::library::listing::ImmichStackBadge {
                stack_id: stack.id.clone(),
                count,
                is_primary: asset.id == stack.primary_asset_id,
                parent: Some(parent_path.clone()),
            });
            placeholders.push(placeholder);
        }
    }
    let mut files = crate::library::albums::get_album_images(local_paths, app_handle).await?;
    for file in &mut files {
        let base = file.path.split("?vc=").next().unwrap_or(&file.path);
        if let Some((favorite, primary)) = info.get(base) {
            file.immich_favorite = Some(*favorite);
            file.immich_stack = Some(crate::library::listing::ImmichStackBadge {
                stack_id: stack.id.clone(),
                count,
                is_primary: *primary,
                parent: Some(parent_path.clone()),
            });
        }
    }
    files.extend(placeholders);
    files.sort_by_key(|file| file.path.clone());
    Ok(files)
}

fn placeholder_file(path: &str, file_modified_at: Option<&str>) -> ImageFile {
    let modified = file_modified_at
        .and_then(|t| chrono::DateTime::parse_from_rfc3339(t).ok())
        .map(|t| t.timestamp().max(0) as u64)
        .unwrap_or(0);
    ImageFile::placeholder(path.to_string(), modified)
}

fn virtual_copies(path: &Path) -> Vec<String> {
    let (Some(folder), Some(name)) = (path.parent(), path.file_name()) else {
        return Vec::new();
    };
    let name = name.to_string_lossy();
    let Ok(files) = std::fs::read_dir(folder) else {
        return Vec::new();
    };
    files
        .flatten()
        .filter_map(|file| {
            let file_name = file.file_name().to_string_lossy().into_owned();
            match crate::library::sidecars::parse_sidecar_name(&file_name) {
                Some((base, Some(id))) if base == name => {
                    Some(format!("{}?vc={id}", path.display()))
                }
                _ => None,
            }
        })
        .collect()
}
