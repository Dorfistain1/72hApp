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

/** A small Knowledge Base for the answer engine tests: cs + en, Fallback Language en. */
fun testKnowledgeBase(cards: List<KnowledgeCard> = TEST_CARDS) =
  KnowledgeBase(
    kind = SnapshotKind.DRAFT,
    releaseNumber = null,
    hash = "sha256:" + "0".repeat(64),
    languages = listOf("cs", "en"),
    fallbackLanguage = "en",
    assistantInstructions =
      mapOf("cs" to "Jsi krizový asistent.", "en" to "You are a crisis assistant."),
    appTexts =
      mapOf(
        NO_INFORMATION_TEXT_KEY to
          mapOf(
            "cs" to "K tomu nemám informace.",
            "en" to "I don't have information about this.",
          ),
        PREPARING_GUIDES_TEXT_KEY to
          mapOf(
            "cs" to "Připravuji návody, zeptej se prosím za chvíli.",
            "en" to "I am preparing the guides, please ask again in a minute.",
          ),
        MOST_IMPORTANT_TEXT_KEY to
          mapOf("cs" to "Pro vás je nejdůležitější:", "en" to "What matters most for you:"),
      ),
    cards = cards,
    images =
      listOf(
        CardImage(
          id = "recovery-position",
          url = "https://images.example.org/recovery-position.png",
          sha256 = "0".repeat(64),
          descriptions = mapOf("en" to "Recovery position"),
        ),
        CardImage(
          id = "cpr",
          url = "https://images.example.org/cpr.png",
          sha256 = "1".repeat(64),
          descriptions = mapOf("en" to "CPR"),
        ),
      ),
  )

fun card(
  id: String,
  imageIds: List<String> = emptyList(),
  versions: Map<Language, CardVersion>,
  sources: List<Source> = emptyList(),
) =
  KnowledgeCard(
    id = id,
    folder = emptyList(),
    isTip = false,
    imageIds = imageIds,
    versions = versions,
    sources = sources,
  )

/** The blackout card's Sources: a web handbook, and a leaflet in Czech only with no address. */
val HANDBOOK =
  Source(
    labels = mapOf("cs" to "HZS ČR: Příručka pro přežití", "en" to "HZS ČR: Survival handbook"),
    url = "https://www.hzscr.cz/prirucka",
  )
val LEAFLET = Source(labels = mapOf("cs" to "Leták města Plzně"), url = null)

val BLACKOUT =
  card(
    id = "blackout",
    sources = listOf(HANDBOOK, LEAFLET),
    versions =
      mapOf(
        "cs" to
          CardVersion(
            title = "Výpadek proudu",
            body = "Vypni spotřebiče. Nech zapnuté jedno světlo. Ledničku neotvírej.",
            keywords = listOf("blackout", "nejde elektřina", "tma", "bez elektřiny"),
          ),
        "en" to
          CardVersion(
            title = "Power outage",
            body = "Switch off appliances. Leave one light on. Keep the fridge closed.",
            keywords = listOf("blackout", "no electricity", "power cut", "dark"),
          ),
      ),
  )

val WATER =
  card(
    id = "water",
    versions =
      mapOf(
        "cs" to
          CardVersion(
            title = "Pitná voda",
            body = "Počítej se 2 litry vody na osobu a den. Nejistou vodu převař.",
            keywords = listOf("žízeň", "nejde voda", "zásoba vody"),
          ),
        "en" to
          CardVersion(
            title = "Drinking water",
            body = "Plan for 2 litres of water per person per day. Boil water you are unsure of.",
            keywords = listOf("thirst", "no running water", "water supply"),
          ),
      ),
  )

val FIRST_AID =
  card(
    id = "first-aid",
    imageIds = listOf("recovery-position", "cpr"),
    versions =
      mapOf(
        "cs" to
          CardVersion(
            title = "První pomoc: bezvědomí",
            body =
              "Zavolej 155. Když dýchá, otoč ho do stabilizované polohy. " +
                "Když nedýchá, začni resuscitaci.",
            keywords = listOf("omdlel", "nereaguje", "nedýchá", "resuscitace"),
          ),
        "en" to
          CardVersion(
            title = "First aid: unconscious person",
            body = "Call 155. If they breathe, use the recovery position. If not, start CPR.",
            keywords = listOf("fainted", "not responding", "not breathing", "CPR"),
          ),
      ),
  )

/** Exists in Czech only. */
val EMERGENCY_KIT =
  card(
    id = "emergency-kit",
    versions =
      mapOf(
        "cs" to
          CardVersion(
            title = "Evakuační zavazadlo",
            body = "Sbal doklady, léky, svítilnu, rádio a powerbanku.",
            keywords = listOf("batoh", "co si sbalit", "evakuace"),
          )
      ),
  )

val TEST_CARDS = listOf(BLACKOUT, WATER, FIRST_AID, EMERGENCY_KIT)
