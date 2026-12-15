package com.blek.blexsy

import com.blek.blexsy.data.parseBackendLyrics
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Test

class BackendLyricsTest {
    private fun parse(raw: String) = parseBackendLyrics(Json.parseToJsonElement(raw).jsonObject)

    @Test fun syncedKeepsWordTimingAndUploadSource() {
        val result = parse("""{"isrc":"X","lyrics":{"kind":"synced","source":"upload","plain":"Hello world","synced":"[00:10.00]<00:10.00>Hello <00:11.00>world"}}""")
        assertEquals("upload", result.source)
        assertEquals(true, result.isSynced)
        assertEquals(true, result.hasWordSync)
        assertEquals(10_000L, result.parsedLines.first { !it.isGap }.timeMs)
    }

    @Test fun plainNullAndInstrumentalAreNotSynced() {
        assertEquals("Hello\nworld", parse("""{"lyrics":{"kind":"plain","source":"LRCLIB","plain":"Hello\nworld"}}""").lyrics)
        assertEquals(false, parse("""{"lyrics":{"kind":"plain","plain":"Hello"}}""").isSynced)
        assertEquals("", parse("""{"lyrics":null}""").lyrics)
        assertEquals("", parse("""{"lyrics":{"kind":"instrumental","plain":"ignored"}}""").lyrics)
        assertEquals("Hello", parse("""{"lyrics":{"kind":"synced","synced":null,"plain":"Hello"}}""").lyrics)
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsUnknownKind() { parse("""{"lyrics":{"kind":"unexpected"}}""") }
}
