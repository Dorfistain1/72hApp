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
 * The Knowledge Bases built into the APK, so the app works from first launch with no Sync.
 * Format: `contract/snapshot.md` at the repo root.
 *
 * - The latest Release, which the build fetches from the Studio (`bundleLatestRelease` in
 *   `app/build.gradle.kts`); absent while no Release has been cut or no Studio is set up.
 * - The sample Knowledge Base (Release 0), kept in the sources: sample Knowledge Cards and every
 *   App Text the app shows in cs and en. The app answers from it when there is no Release, and
 *   always takes from it an App Text that a Release lacks.
 */
class BundledKnowledgeBaseDir(val dir: String) {
  val snapshot: String
    get() = "$dir/snapshot.json"

  /** Images are stored under their image id, without a file extension. */
  fun image(imageId: String) = "$dir/images/$imageId"
}

val BUNDLED_RELEASE = BundledKnowledgeBaseDir("knowledge_base")

val SAMPLE_KNOWLEDGE_BASE = BundledKnowledgeBaseDir("knowledge_base_sample")
