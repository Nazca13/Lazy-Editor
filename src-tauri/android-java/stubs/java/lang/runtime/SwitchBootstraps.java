package java.lang.runtime;

import java.lang.invoke.CallSite;
import java.lang.invoke.MethodHandles;
import java.lang.invoke.MethodType;

/** Compile-time signature stub for pattern switches. */
public final class SwitchBootstraps {
    private SwitchBootstraps() {}
    public static CallSite typeSwitch(MethodHandles.Lookup lookup, String invocationName, MethodType invocationType, Object... labels) { throw new UnsupportedOperationException(); }
    public static CallSite enumSwitch(MethodHandles.Lookup lookup, String invocationName, MethodType invocationType, Object... labels) { throw new UnsupportedOperationException(); }
}
