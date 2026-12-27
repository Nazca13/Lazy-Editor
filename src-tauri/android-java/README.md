# Java on Android

`scripts/build-java-android.sh` turns these sources plus two pinned upstream jars
into `gen/android/app/src/main/assets/java/` (bundled in the APK, ~7 MB):

| File | What |
|---|---|
| `ecj.dex.jar` | Eclipse Compiler for Java 3.38.0 (EPL-2.0), dexed for ART |
| `d8.dex.jar` | D8 dexer from R8 9.6.3 (BSD-3-Clause), dexed for ART |
| `compat.dex.jar` | `compat/`: the one JDK type ECJ needs that ART lacks (`javax.lang.model.SourceVersion`) |
| `java-stubs.jar` | compile classpath: `java.*`/`javax.*` of the Android SDK `android.jar` + `stubs/` (bootstrap signatures for lambdas, string concat, records, pattern switches; D8 desugars them) |

At runtime ART's `dalvikvm` (`/apex/com.android.art/bin`) runs ECJ, then D8, then the program
(`src-tauri/src/android_java.rs`). ECJ 3.40+ calls `Runtime.version()`, which ART
does not have, so 3.38.0 (Java 22 language level) is the newest that works.
