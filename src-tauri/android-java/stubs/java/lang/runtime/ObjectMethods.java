package java.lang.runtime;

import java.lang.invoke.MethodHandle;
import java.lang.invoke.MethodHandles;
import java.lang.invoke.TypeDescriptor;

/** Compile-time signature stub for records; D8 desugars records. */
public final class ObjectMethods {
    private ObjectMethods() {}
    public static Object bootstrap(MethodHandles.Lookup lookup, String methodName, TypeDescriptor type, Class<?> recordClass, String names, MethodHandle... getters) { throw new UnsupportedOperationException(); }
}
