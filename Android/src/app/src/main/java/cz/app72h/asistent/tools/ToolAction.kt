/*
 * Copyright 2026 Google LLC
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

package cz.app72h.asistent.tools

/** Enumerates the types of action events produced by running tool definitions. */
enum class ToolActionName() {
  SKILL_PROGRESS
}

/**
 * Base class for side-effect actions emitted by a running tool into
 * [ToolExecutionContext.actionChannel].
 *
 * @property name Identifies the category of this tool action.
 */
open class ToolAction(val name: ToolActionName)

/**
 * Emitted to publish progress of a skill call to the chat UI.
 *
 * @property label The concise status summary shown in the progress panel.
 * @property inProgress Whether this step is actively running or completed.
 * @property addItemTitle Optional title for an expanded detailed item added to the progress log.
 * @property addItemDescription Optional multi-line details or parameters shown under
 *   [addItemTitle].
 * @property customData Optional tool or skill metadata associated with this progress item.
 */
class SkillProgressToolAction(
  val label: String,
  val inProgress: Boolean,
  val addItemTitle: String = "",
  val addItemDescription: String = "",
  val customData: Any? = null,
) : ToolAction(name = ToolActionName.SKILL_PROGRESS)
