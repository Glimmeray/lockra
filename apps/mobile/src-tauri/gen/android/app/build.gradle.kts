plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val repository = rootProject.file("../../../../..")
val windows = System.getProperty("os.name").startsWith("Windows")
val abis = providers.gradleProperty("lockraAbis").orElse("arm64-v8a,x86_64").get().split(',')
val nativeOutput = layout.buildDirectory.dir("generated/jniLibs")
val webOutput = layout.buildDirectory.dir("generated/webAssets")
val releaseVersion = Regex("\"version\"\\s*:\\s*\"([^\"]+)\"").find(repository.resolve("package.json").readText())!!.groupValues[1]
val versionParts = releaseVersion.split('.').map(String::toInt)

android {
    namespace = "dev.lockra.mobile"
    compileSdk = 36
    ndkVersion = "28.2.13676358"
    defaultConfig {
        applicationId = "dev.lockra.mobile"
        minSdk = 26
        targetSdk = 36
        versionCode = versionParts[0] * 1_000_000 + versionParts[1] * 1_000 + versionParts[2]
        versionName = releaseVersion
        ndk { abiFilters += abis }
    }
    buildTypes {
        getByName("release") {
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    kotlinOptions { jvmTarget = "1.8" }
    buildFeatures { buildConfig = true }
    sourceSets.getByName("main") {
        java.setSrcDirs(listOf("src/main/kotlin"))
        assets.srcDir(webOutput)
        jniLibs.srcDir(nativeOutput)
    }
}
kotlin.sourceSets.getByName("main").kotlin.setSrcDirs(listOf("src/main/kotlin"))

val buildWeb by tasks.registering(Exec::class) {
    workingDir(repository)
    commandLine(if (windows) listOf("cmd", "/c", "corepack", "pnpm", "--filter", "@lockra/mobile", "build") else listOf("corepack", "pnpm", "--filter", "@lockra/mobile", "build"))
}
val copyWeb by tasks.registering(Sync::class) {
    dependsOn(buildWeb)
    from(repository.resolve("apps/mobile/dist"))
    into(webOutput)
}

for (profile in listOf("debug", "release")) {
    val capitalized = profile.replaceFirstChar { it.uppercase() }
    val buildNative = tasks.register<Exec>("buildNative$capitalized") {
        workingDir(repository)
        val sdk = android.sdkDirectory
        environment("ANDROID_HOME", sdk.absolutePath)
        environment("ANDROID_NDK_HOME", sdk.resolve("ndk/${android.ndkVersion}").absolutePath)
        val args = mutableListOf("cargo", "ndk", "--platform", "26")
        abis.forEach { args.addAll(listOf("-t", it)) }
        args.addAll(listOf("-o", nativeOutput.get().asFile.absolutePath, "build", "--manifest-path", repository.resolve("apps/mobile/native-core/Cargo.toml").absolutePath))
        if (profile == "release") args.add("--release")
        commandLine(args)
    }
    tasks.matching { it.name == "merge${capitalized}JniLibFolders" }.configureEach { dependsOn(buildNative) }
}

tasks.matching { it.name == "preBuild" }.configureEach { dependsOn(copyWeb) }

dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("com.google.android.material:material:1.12.0")
}
