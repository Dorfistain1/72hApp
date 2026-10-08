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

package cz.app72h.asistent.core

/** Which of the two builds the app is: `dev` for the team, `prod` for Citizens. */
enum class Flavour {
  DEV,
  PROD;

  /** The hidden screen where the team chooses the answer engine and the model. */
  val hasDeveloperScreen: Boolean
    get() = this == DEV

  /** Only the team's app may ever see a Draft; Citizens get Releases only. */
  val mayReadDraft: Boolean
    get() = this == DEV

  companion object {
    /** The flavour of a build named [name] (Gradle's flavour name); anything unknown is `prod`. */
    fun fromBuildName(name: String): Flavour = if (name == "dev") DEV else PROD
  }
}
