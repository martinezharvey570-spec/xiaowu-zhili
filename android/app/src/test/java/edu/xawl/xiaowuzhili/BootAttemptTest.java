package edu.xawl.xiaowuzhili;

import org.junit.Test;

import static edu.xawl.xiaowuzhili.BootAttempt.Action.*;
import static org.junit.Assert.*;

public class BootAttemptTest {
    @Test public void cancelledSubresourceCannotEndAHealthyPage() {
        BootAttempt first = new BootAttempt(false);
        assertFalse(first.needsProbe());
        first.noteAssetError();
        assertTrue(first.needsProbe());
        assertTrue(first.markPageFinished());
        assertEquals(HANDOFF, first.probe("\"DONE\""));
        assertEquals(IGNORE, first.fail());
    }

    @Test public void lateScriptErrorDoesNotBreakBundledRecovery() {
        BootAttempt fallback = new BootAttempt(true);
        assertTrue(fallback.needsProbe());
        fallback.noteAssetError();
        assertEquals(WAIT, fallback.probe("\"WAIT\""));
        assertEquals(HANDOFF, fallback.probe("\"DONE\""));
    }

    @Test public void stalledPageReloadsOnceEvenIfProbeNeverReturns() {
        BootAttempt first = new BootAttempt(false);
        assertEquals(WAIT, first.probe("\"WAIT\""));
        assertEquals(RELOAD, first.fail());
        assertEquals(IGNORE, first.probe("\"DONE\""));
        assertEquals(IGNORE, first.fail());

        BootAttempt second = new BootAttempt(true);
        assertEquals(RECONNECT, second.fail());
        assertEquals(IGNORE, second.fail());
    }

    @Test public void lostBridgeAndExplicitWebErrorCanBothHandOff() {
        for (String reply : new String[]{"\"DONE\"", "\"ERR\""}) {
            BootAttempt attempt = new BootAttempt(true);
            assertEquals(HANDOFF, attempt.probe(reply));
            assertEquals(IGNORE, attempt.fail());
        }
    }

    @Test public void missingScriptRequiresConsecutiveEvidence() {
        BootAttempt attempt = new BootAttempt(false);
        assertEquals(WAIT, attempt.probe("\"NO_APP\""));
        assertEquals(WAIT, attempt.probe(null));
        assertEquals(WAIT, attempt.probe("\"NO_APP\""));
        assertEquals(WAIT, attempt.probe("\"NO_APP\""));
        assertEquals(RELOAD, attempt.probe("\"NO_APP\""));
    }

    @Test public void duplicatePageFinishedCannotResetDeadline() {
        BootAttempt attempt = new BootAttempt(false);
        assertTrue(attempt.markPageFinished());
        assertFalse(attempt.markPageFinished());
        assertEquals(RELOAD, attempt.fail());
        assertFalse(attempt.markPageFinished());
    }
}
