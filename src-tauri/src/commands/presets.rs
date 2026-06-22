//! Custom user presets: a saved Advanced-mode recipe (the ffmpeg command + its
//! output container) plus any bundled assets (e.g. a watermark image).
//!
//! Presets are deliberately stored *outside* settings.json — they carry binary
//! assets and grow over time. The index lives at `<app_data>/presets.json` and
//! each preset's copied assets at `<app_data>/preset-assets/<id>/`.
//!
//! Assets are referenced in the stored command by a stable `{asset:<key>}`
//! placeholder rather than an absolute path, so a preset keeps working even if
//! the original source image is moved/deleted and stays portable if the data dir
//! relocates. `apply_preset` resolves those placeholders back to the on-disk copy
//! at use time.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PresetAsset {
    /// Placeholder key, e.g. "watermark" → `{asset:watermark}` in the command.
    pub key: String,
    /// Stored file name inside the preset's asset folder.
    pub file: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Preset {
    pub id: String,
    pub name: String,
    /// Epoch-millis string (sortable; avoids a date-lib dependency).
    pub created_at: String,
    #[serde(default = "schema_version")]
    pub version: u32,
    /// The built-in template this derived from (or absent when fully custom).
    /// Kept so the editor can later re-prefill the structured controls.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub feature_id: Option<String>,
    /// Structured prompt values (fps, position, size, …); future-proofing for
    /// re-editable presets. Asset params hold their `{asset:<key>}` placeholder.
    #[serde(default)]
    pub params: HashMap<String, String>,
    #[serde(default)]
    pub assets: Vec<PresetAsset>,
    pub ext: String,
    /// The command to run, with `{input}`/`{output}` and `{asset:<key>}` tokens.
    pub command: String,
}

/// An asset to bundle at save time: the placeholder key + the source file to copy.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetSource {
    pub key: String,
    pub source_path: String,
}

/// Save payload from the frontend. The command still has concrete asset paths
/// substituted in (from the prompt values); we copy each asset and rewrite the
/// concrete path to a `{asset:<key>}` placeholder before persisting.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewPreset {
    pub name: String,
    #[serde(default)]
    pub feature_id: Option<String>,
    #[serde(default)]
    pub params: HashMap<String, String>,
    pub ext: String,
    pub command: String,
    #[serde(default)]
    pub assets: Vec<AssetSource>,
}

/// A preset resolved for use: asset placeholders replaced with the absolute path
/// of the on-disk copy, ready to drop into the command editor and run.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedPreset {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub feature_id: Option<String>,
    pub params: HashMap<String, String>,
    pub ext: String,
    pub command: String,
}

fn schema_version() -> u32 {
    1
}

fn now_millis() -> String {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
        .to_string()
}

fn index_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("presets.json"))
}

fn asset_dir(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("preset-assets")
        .join(id))
}

/// Read the index, treating a missing/unreadable/invalid file as "no presets".
fn read_index(app: &AppHandle) -> Vec<Preset> {
    let Ok(path) = index_path(app) else { return Vec::new() };
    let Ok(content) = std::fs::read_to_string(&path) else { return Vec::new() };
    serde_json::from_str(&content).unwrap_or_default()
}

fn write_index(app: &AppHandle, presets: &[Preset]) -> Result<(), String> {
    let path = index_path(app)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let content = serde_json::to_string_pretty(presets).map_err(|e| e.to_string())?;
    std::fs::write(&path, content).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn list_presets(app: AppHandle) -> Result<Vec<Preset>, String> {
    Ok(read_index(&app))
}

/// Copy each asset into the preset's (freshly cleared) asset folder and swap its
/// concrete source path for a stable `{asset:<key>}` placeholder in the command
/// and the matching structured param. Returns the rewritten command/params/assets.
fn bundle_assets(
    app: &AppHandle,
    id: &str,
    mut command: String,
    mut params: HashMap<String, String>,
    sources: &[AssetSource],
) -> Result<(String, HashMap<String, String>, Vec<PresetAsset>), String> {
    let dir = asset_dir(app, id)?;
    // Start clean so an update doesn't accumulate stale files.
    let _ = std::fs::remove_dir_all(&dir);

    let mut assets = Vec::new();
    if !sources.is_empty() {
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        for src in sources {
            let source = std::path::Path::new(&src.source_path);
            let file_name = source
                .file_name()
                .ok_or_else(|| format!("invalid asset path: {}", src.source_path))?
                .to_string_lossy()
                .to_string();
            std::fs::copy(source, dir.join(&file_name))
                .map_err(|e| format!("could not copy asset '{}': {e}", src.source_path))?;

            let placeholder = format!("{{asset:{}}}", src.key);
            command = command.replace(&src.source_path, &placeholder);
            if let Some(value) = params.get_mut(&src.key) {
                *value = placeholder;
            }
            assets.push(PresetAsset {
                key: src.key.clone(),
                file: file_name,
            });
        }
    }

    Ok((command, params, assets))
}

#[tauri::command]
pub async fn save_preset(preset: NewPreset, app: AppHandle) -> Result<Preset, String> {
    let id = uuid::Uuid::new_v4().to_string();
    let (command, params, assets) =
        bundle_assets(&app, &id, preset.command, preset.params, &preset.assets)?;

    let new = Preset {
        id,
        name: preset.name,
        created_at: now_millis(),
        version: schema_version(),
        feature_id: preset.feature_id,
        params,
        assets,
        ext: preset.ext,
        command,
    };

    let mut all = read_index(&app);
    all.push(new.clone());
    write_index(&app, &all)?;
    Ok(new)
}

#[tauri::command]
pub async fn update_preset(
    id: String,
    preset: NewPreset,
    app: AppHandle,
) -> Result<Preset, String> {
    let mut all = read_index(&app);
    let pos = all
        .iter()
        .position(|p| p.id == id)
        .ok_or_else(|| format!("preset {id} not found"))?;

    let (command, params, assets) =
        bundle_assets(&app, &id, preset.command, preset.params, &preset.assets)?;

    let updated = Preset {
        id: id.clone(),
        name: preset.name,
        // Preserve the original creation time; bump everything else.
        created_at: all[pos].created_at.clone(),
        version: schema_version(),
        feature_id: preset.feature_id,
        params,
        assets,
        ext: preset.ext,
        command,
    };
    all[pos] = updated.clone();
    write_index(&app, &all)?;
    Ok(updated)
}

#[tauri::command]
pub async fn rename_preset(id: String, name: String, app: AppHandle) -> Result<(), String> {
    let mut all = read_index(&app);
    let preset = all
        .iter_mut()
        .find(|p| p.id == id)
        .ok_or_else(|| format!("preset {id} not found"))?;
    preset.name = name;
    write_index(&app, &all)
}

#[tauri::command]
pub async fn delete_preset(id: String, app: AppHandle) -> Result<(), String> {
    let mut all = read_index(&app);
    all.retain(|p| p.id != id);
    write_index(&app, &all)?;
    // Best-effort asset cleanup; a missing dir is fine.
    if let Ok(dir) = asset_dir(&app, &id) {
        let _ = std::fs::remove_dir_all(&dir);
    }
    Ok(())
}

#[tauri::command]
pub async fn apply_preset(id: String, app: AppHandle) -> Result<ResolvedPreset, String> {
    let preset = read_index(&app)
        .into_iter()
        .find(|p| p.id == id)
        .ok_or_else(|| format!("preset {id} not found"))?;

    let dir = asset_dir(&app, &preset.id)?;
    let mut command = preset.command;
    let mut params = preset.params;
    for asset in &preset.assets {
        let placeholder = format!("{{asset:{}}}", asset.key);
        let abs = dir.join(&asset.file).to_string_lossy().to_string();
        command = command.replace(&placeholder, &abs);
        if let Some(value) = params.get_mut(&asset.key) {
            *value = abs.clone();
        }
    }

    Ok(ResolvedPreset {
        id: preset.id,
        name: preset.name,
        feature_id: preset.feature_id,
        params,
        ext: preset.ext,
        command,
    })
}
