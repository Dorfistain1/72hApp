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

package cz.app72h.asistent.ui.common.chat

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** A saved conversation keeps each answer's source cards and Guess flag. */
class ChatMessageMapperTest {
  private fun roundTrip(message: ChatMessage): ChatMessage? = runBlocking {
    val proto = ChatMessageMapper.serializeMessage(message, "session", null, Dispatchers.Unconfined)
    ChatMessageMapper.deserializeProtoMessage(proto!!, Dispatchers.Unconfined)
  }

  @Test
  fun anAnswerKeepsItsSourceCards() {
    val restored =
      roundTrip(ChatMessageAnswer("Zavolej 155.", listOf("first-aid"), isGuess = false))
        as ChatMessageAnswer

    assertEquals("Zavolej 155.", restored.content)
    assertEquals(ChatSide.AGENT, restored.side)
    assertEquals(listOf("first-aid"), restored.sourceCardIds)
    assertFalse(restored.isGuess)
  }

  @Test
  fun aGuessStaysAGuess() {
    val restored =
      roundTrip(ChatMessageAnswer("Možná.", emptyList(), isGuess = true)) as ChatMessageAnswer

    assertTrue(restored.isGuess)
    assertEquals(emptyList<String>(), restored.sourceCardIds)
  }

  @Test
  fun aQuestionIsPlainText() {
    val restored = roundTrip(ChatMessageText("Nejde proud", ChatSide.USER))

    assertFalse(restored is ChatMessageAnswer)
    assertEquals("Nejde proud", (restored as ChatMessageText).content)
  }
}
