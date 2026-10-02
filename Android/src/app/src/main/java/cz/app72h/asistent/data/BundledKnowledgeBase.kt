/*
 * Copyright 2026 The 72hApp Authors
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

package cz.app72h.asistent.data

/**
 * The Knowledge Base built into the APK, so the app works from first launch with no Sync.
 * Format: `contract/snapshot.md` at the repo root. For now it holds sample Knowledge Cards only.
 */
const val BUNDLED_KNOWLEDGE_BASE_DIR = "knowledge_base"

const val BUNDLED_SNAPSHOT_ASSET = "$BUNDLED_KNOWLEDGE_BASE_DIR/snapshot.json"

/** Images are stored under their image id, without a file extension. */
fun bundledImageAsset(imageId: String) = "$BUNDLED_KNOWLEDGE_BASE_DIR/images/$imageId"
