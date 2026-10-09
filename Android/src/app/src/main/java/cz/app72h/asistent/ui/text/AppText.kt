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

package cz.app72h.asistent.ui.text

import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import cz.app72h.asistent.core.AppTexts

/**
 * Every App Text the app shows, by its key in the Knowledge Base (ADR-0003). The bundled snapshot
 * has each of them in cs and en; BundledKnowledgeBaseTest checks it. Placeholders are `{name}`.
 */
enum class AppText(val key: String) {
  COMMON_CANCEL("common.cancel"),
  COMMON_CLOSE("common.close"),
  COMMON_OK("common.ok"),
  COMMON_COPY("common.copy"),
  COMMON_SHARE("common.share"),
  COMMON_SAVE("common.save"),
  COMMON_DOWNLOAD("common.download"),
  COMMON_ERROR("common.error"),
  COMMON_RESTORE_DEFAULT("common.restoreDefault"),
  COMMON_TRY_IT("common.tryIt"),
  APP_MODEL_LIST_LOAD_FAILED("app.modelListLoadFailed"),
  APP_TASK_LABEL("app.taskLabel"),
  CHAT_EMPTY_TITLE("chat.emptyTitle"),
  CHAT_EMPTY_CONTENT("chat.emptyContent"),
  MODEL_PICKER_TITLE("modelPicker.title"),
  CHAT_INITIALIZING_TITLE("chat.initializingTitle"),
  CHAT_INITIALIZING_CONTENT("chat.initializingContent"),
  CHAT_LOADING_TIP("chat.loadingTip"),
  CHAT_INPUT_PLACEHOLDER("chat.inputPlaceholder"),
  CHAT_QUESTION_PLACEHOLDER("chat.questionPlaceholder"),
  CHAT_YOU("chat.you"),
  CHAT_AGENT_NAME("chat.agentName"),
  CHAT_SHOW_THINKING("chat.showThinking"),
  CHAT_RUN_AGAIN("chat.runAgain"),
  CHAT_VIEW_CONSOLE_LOGS("chat.viewConsoleLogs"),
  CHAT_SAVED_TO_ALBUM("chat.savedToAlbum"),
  CHAT_SAVE_TO_ALBUM_FAILED("chat.saveToAlbumFailed"),
  CHAT_COPIED_TO_CLIPBOARD("chat.copiedToClipboard"),
  ANSWER_GUESS_WARNING("answer.guessWarning"),
  ANSWER_SOURCE("answer.source"),
  KNOWLEDGE_CARD_CLOSE("knowledgeCard.close"),
  ANSWER_SETTINGS_TITLE("answerSettings.title"),
  ANSWER_SETTINGS_ALLOW_GUESSES("answerSettings.allowGuesses"),
  ANSWER_SETTINGS_ALLOW_GUESSES_DESCRIPTION("answerSettings.allowGuessesDescription"),
  ANSWER_SETTINGS_SHORTEN_ANSWERS("answerSettings.shortenAnswers"),
  ANSWER_SETTINGS_SHORTEN_ANSWERS_DESCRIPTION("answerSettings.shortenAnswersDescription"),
  ANSWER_SETTINGS_USE_GPU("answerSettings.useGpu"),
  ANSWER_SETTINGS_USE_GPU_DESCRIPTION("answerSettings.useGpuDescription"),
  ABOUT_ME_TITLE("aboutMe.title"),
  ABOUT_ME_INTRO("aboutMe.intro"),
  ABOUT_ME_PLACEHOLDER("aboutMe.placeholder"),
  ABOUT_ME_COUNTER("aboutMe.counter"),
  ABOUT_ME_PRIVACY("aboutMe.privacy"),
  ABOUT_ME_USE("aboutMe.use"),
  ABOUT_ME_SETTINGS_DESCRIPTION("aboutMe.settingsDescription"),
  ABOUT_ME_SKIP("aboutMe.skip"),
  ABOUT_ME_CONTINUE("aboutMe.continue"),
  LANGUAGE_TITLE("language.title"),
  LANGUAGE_CD_ICON("language.cdIcon"),
  CHAT_HISTORY_TITLE("chatHistory.title"),
  CHAT_HISTORY_NEW_CHAT("chatHistory.newChat"),
  CHAT_HISTORY_CLEAR_ALL("chatHistory.clearAll"),
  CHAT_HISTORY_DEMO_NOTICE("chatHistory.demoNotice"),
  CHAT_HISTORY_CLEAR_TITLE("chatHistory.clearTitle"),
  CHAT_HISTORY_CLEAR_CONTENT("chatHistory.clearContent"),
  CHAT_TOKEN_LIMIT_REACHED("chat.tokenLimitReached"),
  CHAT_COMPRESS_AND_CONTINUE("chat.compressAndContinue"),
  CHAT_NEW_CHAT("chat.newChat"),
  CHAT_COMPRESSING_CONTEXT("chat.compressingContext"),
  CHAT_CONTEXT_COMPRESSED("chat.contextCompressed"),
  CHAT_TOKEN_LIMIT_REMEMBER("chat.tokenLimitRemember"),
  CHAT_CONTEXT_COMPACTION_FAILED("chat.contextCompactionFailed"),
  CONFIG_TITLE("config.title"),
  CONFIG_TAB_MODEL("config.tabModel"),
  CONFIG_TAB_SYSTEM_PROMPT("config.tabSystemPrompt"),
  CONFIG_MAX_TOKENS("config.maxTokens"),
  CONFIG_MAX_OUTPUT_TOKENS("config.maxOutputTokens"),
  CONFIG_TOP_K("config.topK"),
  CONFIG_TOP_P("config.topP"),
  CONFIG_TEMPERATURE("config.temperature"),
  CONFIG_DEFAULT_MAX_TOKENS("config.defaultMaxTokens"),
  CONFIG_ENABLE_THINKING("config.enableThinking"),
  CONFIG_ENABLE_SPECULATIVE_DECODING("config.enableSpeculativeDecoding"),
  CONFIG_ENABLE_CONTEXT_COMPRESSION("config.enableContextCompression"),
  CONFIG_ENABLE_CONTEXT_COMPRESSION_DESCRIPTION("config.enableContextCompressionDescription"),
  CONFIG_MAX_RESULT_COUNT("config.maxResultCount"),
  CONFIG_ACCELERATOR("config.accelerator"),
  CONFIG_MAX_TOKENS_WARNING("config.maxTokensWarning"),
  CONFIG_SYSTEM_PROMPT_PLACEHOLDER("config.systemPromptPlaceholder"),
  CONFIG_SYSTEM_PROMPT_UPDATED("config.systemPromptUpdated"),
  MEMORY_WARNING_TITLE("memoryWarning.title"),
  MEMORY_WARNING_CONTENT("memoryWarning.content"),
  MEMORY_WARNING_PROCEED_ANYWAY("memoryWarning.proceedAnyway"),
  LOGS_TITLE("logs.title"),
  LOGS_FILTER_PLACEHOLDER("logs.filterPlaceholder"),
  LOGS_NO_MATCH("logs.noMatch"),
  LOGS_CLEAR_FILTER("logs.clearFilter"),
  DOWNLOAD_BACKGROUND_NOTICE("download.backgroundNotice"),
  DOWNLOAD_NOTIFICATION_TITLE_SUCCESS("download.notificationTitleSuccess"),
  DOWNLOAD_NOTIFICATION_CONTENT_SUCCESS("download.notificationContentSuccess"),
  DOWNLOAD_NOTIFICATION_TITLE_FAIL("download.notificationTitleFail"),
  DOWNLOAD_NOTIFICATION_CONTENT_FAIL("download.notificationContentFail"),
  DOWNLOAD_SAMPLE_IMAGES("download.sampleImages"),
  DOWNLOAD_EXTRA_DATA_TITLE_SUCCESS("download.extraDataTitleSuccess"),
  DOWNLOAD_EXTRA_DATA_CONTENT_SUCCESS("download.extraDataContentSuccess"),
  DOWNLOAD_EXTRA_DATA_TITLE_FAIL("download.extraDataTitleFail"),
  DOWNLOAD_EXTRA_DATA_CONTENT_FAIL("download.extraDataContentFail"),
  A11Y_BACK("a11y.back"),
  A11Y_STOP("a11y.stop"),
  A11Y_CLOSE("a11y.close"),
  A11Y_SELECTED("a11y.selected"),
  A11Y_MODEL_SETTINGS("a11y.modelSettings"),
  A11Y_ANSWER_SETTINGS("a11y.answerSettings"),
  A11Y_CHANGE_MODEL("a11y.changeModel"),
  A11Y_PROMPT_INPUT("a11y.promptInput"),
  A11Y_SEND_PROMPT("a11y.sendPrompt"),
  A11Y_DELETE_INPUT_HISTORY_ENTRY("a11y.deleteInputHistoryEntry"),
  A11Y_USER_IMAGE("a11y.userImage"),
  A11Y_USER_IMAGE_IN_GROUP("a11y.userImageInGroup"),
  A11Y_DOWNLOADED("a11y.downloaded"),
  A11Y_NOT_DOWNLOADED("a11y.notDownloaded"),
  A11Y_DOWNLOADING("a11y.downloading"),
  A11Y_DOWNLOAD_FAILED("a11y.downloadFailed"),
  A11Y_CHAT_PANEL("a11y.chatPanel"),
  A11Y_MORE_OPTIONS("a11y.moreOptions"),
  A11Y_SCROLL_TO_BOTTOM("a11y.scrollToBottom"),
  A11Y_CHAT_HISTORY("a11y.chatHistory"),
  A11Y_DOWNLOAD_PROGRESS("a11y.downloadProgress"),
  A11Y_DOWNLOAD_COMPLETED("a11y.downloadCompleted"),
  A11Y_ZOOM_IN("a11y.zoomIn"),
  A11Y_ZOOM_OUT("a11y.zoomOut"),
  PREPARATION_TITLE("preparation.title"),
  PREPARATION_INTRO("preparation.intro"),
  PREPARATION_SIZE("preparation.size"),
  PREPARATION_WIFI("preparation.wifi"),
  PREPARATION_NOT_ENOUGH_SPACE("preparation.notEnoughSpace"),
  PREPARATION_FAILED("preparation.failed"),
  PREPARATION_TIPS_ONLY("preparation.tipsOnly"),
  PREPARATION_NOTICE("preparation.notice"),
  PREPARATION_ADVANCED("preparation.advanced"),
  PREPARATION_MODEL_ITEM("preparation.modelItem"),
  PREPARATION_RECOMMENDED("preparation.recommended"),
  TIPS_TITLE("tips.title"),
  TIPS_INTRO("tips.intro"),
  TIPS_SEARCH("tips.search"),
  TIPS_TIP("tips.tip"),
  TIPS_NO_RESULTS("tips.noResults"),
  EMERGENCY_TITLE("emergency.title"),
  EMERGENCY_INTRO("emergency.intro"),
  EMERGENCY_N112("emergency.n112"),
  EMERGENCY_N150("emergency.n150"),
  EMERGENCY_N155("emergency.n155"),
  EMERGENCY_N158("emergency.n158"),
  CHAT_NEW_CONVERSATION("chat.newConversation"),
  BATTERY_LOW("battery.low"),
  RELEASE_UPDATE_TITLE("release.updateTitle"),
  RELEASE_UPDATE_MESSAGE("release.updateMessage"),
  RELEASE_UPDATE_LATER("release.updateLater"),
  RELEASE_UPDATING("release.updating"),
  RELEASE_UPDATED("release.updated"),
  RELEASE_UPDATE_FAILED("release.updateFailed"),
  RELEASE_UPDATE_BADGE("release.updateBadge"),
}

/** The app's wording in the Citizen's language; provided at the root of the UI. */
val LocalAppTexts =
  staticCompositionLocalOf<AppTexts> { error("LocalAppTexts is provided by MainActivity") }

/** [text] in the Citizen's language, with each `{name}` of [values] filled in. */
@Composable
@ReadOnlyComposable
fun appText(text: AppText, vararg values: Pair<String, Any>): String =
  LocalAppTexts.current.text(text, *values)

fun AppTexts.text(text: AppText, vararg values: Pair<String, Any>): String =
  text(text.key, *values)
