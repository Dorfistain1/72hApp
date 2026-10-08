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

/**
 * Opens something hidden after [required] taps in quick succession (each at most [maxGapMs] after
 * the previous one), like Android's "tap the build number" developer options.
 */
class HiddenTaps(private val required: Int, private val maxGapMs: Long) {
  private var count = 0
  private var lastTapMs = 0L

  /** Records a tap at [nowMs]; true when this tap opens the hidden thing. */
  fun tap(nowMs: Long): Boolean {
    count = if (count > 0 && nowMs - lastTapMs <= maxGapMs) count + 1 else 1
    lastTapMs = nowMs
    if (count < required) return false
    count = 0
    return true
  }
}
