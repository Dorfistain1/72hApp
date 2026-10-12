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

package cz.app72h.asistent.ui.developer

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import cz.app72h.asistent.data.Model
import cz.app72h.asistent.data.Task
import cz.app72h.asistent.ui.modelmanager.ModelManagerViewModel

/** Where the developer screen opens. */
enum class DeveloperPage {
  /** The engine and model choices and the Studio sign-in. */
  OPTIONS,

  /** The Tests (ADR-0006); the sign-in instead while not signed in. */
  TESTS,
}

/**
 * The team's screen where they choose the answer engine and the model independently, sign in to
 * the Studio and run tests. It exists only in the `dev` build: the `dev` source set sets
 * [developerScreen], `prod` sets it to null, so the Citizens' build contains no developer screen at
 * all. The chat's ⋮ menu opens each [DeveloperPage].
 */
interface DeveloperScreen {
  /** The menu item's wording for [page]. */
  @Composable fun label(page: DeveloperPage): String

  @Composable
  fun Show(
    page: DeveloperPage,
    task: Task,
    currentModel: Model,
    modelManagerViewModel: ModelManagerViewModel,
    /** False while a model loads or an answer is generated. */
    canChooseModel: Boolean,
    /** Switches the chat to [Model], as choosing it in the model picker does. */
    onModelChosen: (Model) -> Unit,
    onDismissed: () -> Unit,
  )

  /** Says the app acts as a weak phone (Tips only) and switches that off. */
  @Composable fun WeakPhoneBar(onSwitchOff: () -> Unit, modifier: Modifier)
}

/** Taps on the chat's title that open the developer screen. */
const val DEVELOPER_SCREEN_TAPS = 7

/** The taps must follow each other within this time, so ordinary taps never open it. */
const val DEVELOPER_SCREEN_TAP_GAP_MS = 600L
