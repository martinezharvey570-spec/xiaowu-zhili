package edu.xawl.xiaowuzhili;

import org.junit.Test;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

public class NativeHttpBridgeTest {
    @Test
    public void allowsOnlyCampusHttpsHosts() {
        assertTrue(NativeHttpBridge.isAllowedUrl("https://messageweb.xyz/api/knowledge"));
        assertTrue(NativeHttpBridge.isAllowedUrl("https://www.messageweb.xyz/"));
        assertTrue(NativeHttpBridge.isAllowedUrl("https://api.messageweb.xyz/api/status"));
        assertFalse(NativeHttpBridge.isAllowedUrl("http://messageweb.xyz/"));
        assertFalse(NativeHttpBridge.isAllowedUrl("https://evil.example.com/"));
        assertFalse(NativeHttpBridge.isAllowedUrl("https://messageweb.xyz.evil.com/"));
        assertFalse(NativeHttpBridge.isAllowedUrl("not a url"));
    }
}
