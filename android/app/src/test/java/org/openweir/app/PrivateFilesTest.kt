package org.openweir.app

import java.io.File
import java.nio.file.Files
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class PrivateFilesTest {
    @get:Rule val root = TemporaryFolder()
    private lateinit var folder: File
    private lateinit var export: File

    @Before fun createExport() {
        folder = root.newFolder("files", "tmp", "export").canonicalFile
        export = File(folder, "openweir.owbak").apply { writeText("backup") }
    }

    private fun link(at: File, to: File) = Files.createSymbolicLink(at.toPath(), to.toPath()).toFile()

    @Test fun findsAnExportByPathAndByName() {
        assertEquals(export, folder.fileAt(export.path))
        assertEquals(export, folder.fileNamed(export.name))
    }

    // Android names the app's folder both /data/user/0/<app> and /data/data/<app>.
    @Test fun findsAnExportWhenOnlyOneOfThePathsGoesThroughALink() {
        val alias = link(File(root.root, "alias"), File(root.root, "files"))
        val linked = File(alias, "tmp/export")
        assertEquals(export, folder.fileAt(File(linked, export.name).path))
        assertEquals(export, linked.fileAt(export.path))
        assertEquals(export, linked.fileNamed(export.name))
    }

    @Test fun refusesWhatIsNotDirectlyInTheFolder() {
        val secret = File(root.root, "files/vault").apply { writeText("secret") }
        val nested = File(folder, "nested").apply { mkdir() }
        val inner = File(nested, "inner.log").apply { writeText("log") }
        val sibling = File(root.newFolder("files", "tmp", "export-old"), "old.log").apply { writeText("log") }
        for (file in listOf(secret, inner, sibling, nested, folder)) assertNull(folder.fileAt(file.path))
        for (name in listOf("../../vault", "nested/inner.log", "nested", "", ".", "..", secret.path)) assertNull(folder.fileNamed(name))
    }

    @Test fun refusesALinkThatLeavesTheFolder() {
        val secret = File(root.root, "files/vault").apply { writeText("secret") }
        val leaving = link(File(folder, "leaving.log"), secret)
        assertNull(folder.fileAt(leaving.path))
        assertNull(folder.fileNamed(leaving.name))
    }

    @Test fun refusesAMissingFile() {
        assertNull(folder.fileNamed("missing.log"))
        assertNull(File(root.root, "nowhere").fileNamed(export.name))
    }
}
