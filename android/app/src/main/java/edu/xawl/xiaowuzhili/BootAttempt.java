package edu.xawl.xiaowuzhili;

/** One top-level navigation. Only the UI thread consumes its terminal result. */
final class BootAttempt {
    enum Action { WAIT, HANDOFF, RELOAD, RECONNECT, IGNORE }

    private final boolean retry;
    private boolean pageFinished;
    private boolean ended;
    private boolean assetError;
    private int missingScriptCount;

    BootAttempt(boolean retry) {
        this.retry = retry;
    }

    // A cancelled request or duplicate script fetch doesn't prove the document failed.
    void noteAssetError() {
        if (!ended) assetError = true;
    }

    boolean needsProbe() {
        return retry || assetError;
    }

    boolean markPageFinished() {
        if (ended || pageFinished) return false;
        pageFinished = true;
        return true;
    }

    Action probe(String reply) {
        if (ended) return Action.IGNORE;
        // ERR is a rendered web retry screen, not a blank or still-booting document.
        if ("\"DONE\"".equals(reply) || "\"ERR\"".equals(reply)) {
            ended = true;
            return Action.HANDOFF;
        }
        missingScriptCount = "\"NO_APP\"".equals(reply) ? missingScriptCount + 1 : 0;
        return missingScriptCount >= 3 ? fail() : Action.WAIT;
    }

    Action fail() {
        if (ended) return Action.IGNORE;
        ended = true;
        return retry ? Action.RECONNECT : Action.RELOAD;
    }
}
