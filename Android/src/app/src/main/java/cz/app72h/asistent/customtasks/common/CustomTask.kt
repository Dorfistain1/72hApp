/*
 * Copyright 2025 Google LLC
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

package cz.app72h.asistent.customtasks.common

import android.content.Context
import androidx.compose.runtime.Composable
import cz.app72h.asistent.data.Model
import cz.app72h.asistent.data.Task
import com.google.ai.edge.litertlm.Contents
import kotlinx.coroutines.CoroutineScope

/**
 * A task the app can run: its metadata ([task]), how to initialize and clean up its models, and its
 * main screen. Implementations are bound into a `Set<CustomTask>` with Hilt (`@Provides @IntoSet`).
 *
 * The app has a single task, [cz.app72h.asistent.ui.llmchat.LlmChatTask], and opens straight into
 * its screen. [MainScreen] is shown inside a `Scaffold` that already has the app bar (model name,
 * model selector and configuration button).
 */
interface CustomTask {
  /**
   * The metadata for your task and the models within the task.
   *
   * See comments of [Task] for details.
   */
  val task: Task

  /**
   * Whether models used by this task should be kept alive when navigating away from the task.
   * Defaults to false.
   */
  val keepModelAlive: Boolean
    get() = false

  /**
   * Called to initialize and prepare a model for use with an optional system instruction.
   *
   * This function will be called from a coroutine with Dispatchers.Default dispatcher.
   *
   * @param context The application context.
   * @param coroutineScope The coroutine scope for asynchronous operations.
   * @param model The `Model` object containing information about the model to be initialized.
   * @param systemInstruction The optional system instruction to be used by the model, or `null` if
   *   no system instruction is needed.
   * @param onDone A callback function to be invoked when initialization is complete. Pass an empty
   *   string on success, or an error message on failure.
   */
  fun initializeModelFn(
    context: Context,
    coroutineScope: CoroutineScope,
    model: Model,
    systemInstruction: Contents?,
    onDone: (error: String) -> Unit,
  )

  /**
   * Called to clean up resources associated with a model.
   *
   * @param context The application context.
   * @param coroutineScope The coroutine scope for asynchronous operations.
   * @param model The `Model` object to be cleaned up.
   * @param onDone A callback function to be invoked when cleanup is complete.
   */
  fun cleanUpModelFn(
    context: Context,
    coroutineScope: CoroutineScope,
    model: Model,
    onDone: () -> Unit,
  )

  /**
   * Called when a model associated with this task is deleted from the model repository. Allows
   * tasks to clean up task-specific database files, cancel workers, or release resources.
   *
   * @param context The application context.
   * @param model The `Model` object being deleted.
   */
  fun onDeleteModelFn(context: Context, model: Model) {}

  /**
   * Called when optional extra data files associated with this task's model are removed. Allows
   * tasks to clean up task-specific database files, cancel workers, or release resources.
   *
   * @param context The application context.
   * @param model The `Model` object whose extra data files are being deleted.
   */
  fun onDeleteExtraDataFn(context: Context, model: Model) {}

  /**
   * The main Composable UI for your custom task's detail screen.
   *
   * @param data The data sent from the app. It will typically be a [CustomTaskData].
   */
  @Composable fun MainScreen(data: Any)
}
