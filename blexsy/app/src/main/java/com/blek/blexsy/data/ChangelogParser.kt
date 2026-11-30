package com.blek.blexsy.data

import android.content.Context

data class ChangelogSection(
    val title: String,
    val items: List<String>
)

data class ChangelogRelease(
    val version: String,
    val date: String,
    val sections: List<ChangelogSection>
)

object ChangelogParser {
    private val versionRegex = Regex("""^##\s+\[([^\]]+)\](?:\s*-\s*(.+))?$""")
    private val sectionRegex = Regex("""^###\s+(.+)$""")

    fun loadFromAssets(context: Context): List<ChangelogRelease> {
        return runCatching {
            context.assets.open("changelogs.md").bufferedReader().use { reader ->
                parse(reader.readText())
            }
        }.getOrDefault(emptyList())
    }

    fun parse(raw: String): List<ChangelogRelease> {
        val releases = mutableListOf<ChangelogRelease>()
        var currentVersion: String? = null
        var currentDate = ""
        var currentSections = mutableListOf<MutablePair>()

        fun flushRelease() {
            val ver = currentVersion ?: return
            releases.add(
                ChangelogRelease(
                    version = ver,
                    date = currentDate,
                    sections = currentSections.map { ChangelogSection(it.title, it.items.toList()) }
                )
            )
            currentVersion = null
            currentDate = ""
            currentSections = mutableListOf()
        }

        for (rawLine in raw.lineSequence()) {
            val line = rawLine.trim()
            val vMatch = versionRegex.matchEntire(line)
            if (vMatch != null) {
                flushRelease()
                currentVersion = vMatch.groupValues[1].trim()
                currentDate = vMatch.groupValues[2].trim()
                continue
            }

            if (currentVersion == null) continue

            val sMatch = sectionRegex.matchEntire(line)
            if (sMatch != null) {
                currentSections.add(MutablePair(sMatch.groupValues[1].trim()))
                continue
            }

            if (line.startsWith("- ")) {
                if (currentSections.isEmpty()) {
                    currentSections.add(MutablePair("Perubahan"))
                }
                currentSections.last().items.add(line.removePrefix("- ").trim())
            }
        }
        flushRelease()
        return releases
    }

    private class MutablePair(
        val title: String,
        val items: MutableList<String> = mutableListOf()
    )
}
