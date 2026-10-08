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

import cz.app72h.asistent.core.Tier

/**
 * The model the chat opens with, in every build:
 * 1. the [preferred] one chosen on the developer screen, if it is downloaded;
 * 2. else the downloaded model of the strongest [Tier] the phone's RAM ([ramGb]) supports;
 * 3. else any downloaded model (e.g. one too big for the phone, chosen under "Advanced");
 * 4. else the first model of the list (Preparation is shown until one is downloaded).
 */
fun pickStartModel(
  models: List<Model>,
  isDownloaded: (Model) -> Boolean,
  ramGb: Int,
  preferred: String? = null,
): Model? {
  val downloaded = models.filter(isDownloaded)
  return downloaded.firstOrNull { it.name == preferred }
    ?: Tier.entries.firstNotNullOfOrNull { tier ->
      if (ramGb < tier.minRamGb) null else downloaded.firstOrNull { it.tier == tier }
    }
    ?: downloaded.firstOrNull()
    ?: models.firstOrNull()
}
