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

import androidx.datastore.core.DataStore
import cz.app72h.asistent.core.DeveloperChoice
import cz.app72h.asistent.core.DeveloperChoiceStore
import cz.app72h.asistent.proto.Settings
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking

/** Keeps the developer screen's choices in the Settings proto; an empty field is "not chosen". */
class DataStoreDeveloperChoiceStore(private val dataStore: DataStore<Settings>) :
  DeveloperChoiceStore {
  override fun read(): DeveloperChoice = runBlocking {
    val settings = dataStore.data.first()
    DeveloperChoice(
      engineId = settings.developerEngine.ifEmpty { null },
      modelName = settings.developerModel.ifEmpty { null },
      weakPhone = settings.developerWeakPhone,
    )
  }

  override fun write(choice: DeveloperChoice) {
    runBlocking {
      dataStore.updateData { settings ->
        settings
          .toBuilder()
          .setDeveloperEngine(choice.engineId ?: "")
          .setDeveloperModel(choice.modelName ?: "")
          .setDeveloperWeakPhone(choice.weakPhone)
          .build()
      }
    }
  }
}
