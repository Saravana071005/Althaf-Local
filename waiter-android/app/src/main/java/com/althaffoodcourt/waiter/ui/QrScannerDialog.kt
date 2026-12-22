package com.althaffoodcourt.waiter.ui

import android.Manifest
import android.content.pm.PackageManager
import android.util.Size
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.FlashOff
import androidx.compose.material.icons.filled.FlashOn
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.ContextCompat
import com.althaffoodcourt.waiter.ui.theme.AlthafColors
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.MultiFormatReader
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.common.HybridBinarizer
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

@Composable
fun QrScannerDialog(
    scanningBusy: Boolean,
    errorMessage: String?,
    onQrDetected: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    var hasCameraPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) ==
                PackageManager.PERMISSION_GRANTED
        )
    }
    val permissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission(),
    ) { granted ->
        hasCameraPermission = granted
    }

    LaunchedEffect(Unit) {
        if (!hasCameraPermission) {
            permissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    var torchEnabled by remember { mutableStateOf(false) }
    var boundCamera by remember { mutableStateOf<Camera?>(null) }
    var manualCode by remember { mutableStateOf("") }
    var cameraError by remember { mutableStateOf<String?>(null) }
    val scanDispatched = remember { AtomicBoolean(false) }

    LaunchedEffect(errorMessage) {
        if (!errorMessage.isNullOrBlank()) {
            // Allow retry on scan error
            scanDispatched.set(false)
        }
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Surface(
            modifier = Modifier
                .fillMaxSize()
                .padding(12.dp),
            shape = RoundedCornerShape(18.dp),
            color = AlthafColors.NavyPrimary,
        ) {
            Column(modifier = Modifier.fillMaxSize()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.QrCodeScanner, contentDescription = null, tint = Color.White)
                        Spacer(modifier = Modifier.size(8.dp))
                        Text(
                            text = "Scan Table QR Code",
                            color = Color.White,
                            fontSize = 17.sp,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                    Row {
                        if (hasCameraPermission && boundCamera?.cameraInfo?.hasFlashUnit() == true) {
                            IconButton(
                                onClick = {
                                    torchEnabled = !torchEnabled
                                    boundCamera?.cameraControl?.enableTorch(torchEnabled)
                                },
                            ) {
                                Icon(
                                    imageVector = if (torchEnabled) Icons.Default.FlashOff else Icons.Default.FlashOn,
                                    contentDescription = "Torch",
                                    tint = Color.White,
                                )
                            }
                        }
                        IconButton(onClick = onDismiss) {
                            Icon(Icons.Default.Close, contentDescription = "Close", tint = Color.White)
                        }
                    }
                }

                Box(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .background(Color.Black),
                    contentAlignment = Alignment.Center,
                ) {
                    if (hasCameraPermission) {
                        val cameraExecutor = remember { Executors.newSingleThreadExecutor() }
                        val zxingReader = remember {
                            MultiFormatReader().apply {
                                setHints(
                                    mapOf(
                                        DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE),
                                        DecodeHintType.TRY_HARDER to true,
                                    )
                                )
                            }
                        }
                        val previewView = remember { PreviewView(context) }

                        DisposableEffect(lifecycleOwner) {
                            val cameraProviderFuture = ProcessCameraProvider.getInstance(context)
                            cameraProviderFuture.addListener(
                                {
                                    try {
                                        val provider = cameraProviderFuture.get()
                                        val preview = Preview.Builder().build().apply {
                                            setSurfaceProvider(previewView.surfaceProvider)
                                        }
                                        val analysis = ImageAnalysis.Builder()
                                            .setTargetResolution(Size(960, 720))
                                            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                                            .build()

                                        analysis.setAnalyzer(cameraExecutor) { image ->
                                            try {
                                                if (!scanDispatched.get()) {
                                                    val buffer = image.planes[0].buffer
                                                    val data = ByteArray(buffer.remaining())
                                                    buffer.get(data)
                                                    val source = PlanarYUVLuminanceSource(
                                                        data,
                                                        image.width,
                                                        image.height,
                                                        0,
                                                        0,
                                                        image.width,
                                                        image.height,
                                                        false,
                                                    )
                                                    val bitmap = BinaryBitmap(HybridBinarizer(source))
                                                    val result = zxingReader.decodeWithState(bitmap)
                                                    val text = result?.text?.trim().orEmpty()
                                                    if (text.isNotBlank() && scanDispatched.compareAndSet(false, true)) {
                                                        ContextCompat.getMainExecutor(context).execute {
                                                            onQrDetected(text)
                                                        }
                                                    }
                                                }
                                            } catch (_: Exception) {
                                            } finally {
                                                zxingReader.reset()
                                                image.close()
                                            }
                                        }

                                        provider.unbindAll()
                                        val selector = CameraSelector.DEFAULT_BACK_CAMERA
                                        val fallbackSelector = if (provider.hasCamera(selector)) {
                                            selector
                                        } else {
                                            CameraSelector.DEFAULT_FRONT_CAMERA
                                        }
                                        boundCamera = provider.bindToLifecycle(
                                            lifecycleOwner,
                                            fallbackSelector,
                                            preview,
                                            analysis,
                                        )
                                    } catch (e: Exception) {
                                        cameraError = e.localizedMessage ?: "Camera unavailable on this device."
                                    }
                                },
                                ContextCompat.getMainExecutor(context),
                            )

                            onDispose {
                                try {
                                    ProcessCameraProvider.getInstance(context).get().unbindAll()
                                } catch (_: Exception) {
                                }
                                cameraExecutor.shutdown()
                            }
                        }

                        AndroidView(
                            factory = { previewView },
                            modifier = Modifier.fillMaxSize(),
                        )

                        // Viewfinder Frame
                        Box(
                            modifier = Modifier
                                .size(220.dp)
                                .border(2.dp, Color.White.copy(alpha = 0.85f), RoundedCornerShape(16.dp)),
                        )

                        if (scanningBusy) {
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .background(Color.Black.copy(alpha = 0.55f)),
                                contentAlignment = Alignment.Center,
                            ) {
                                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                    CircularProgressIndicator(color = Color.White)
                                    Spacer(modifier = Modifier.height(10.dp))
                                    Text("Validating Table QR...", color = Color.White, fontWeight = FontWeight.Bold)
                                }
                            }
                        }

                        cameraError?.let { msg ->
                            Surface(
                                color = Color.Black.copy(alpha = 0.8f),
                                modifier = Modifier.padding(16.dp),
                                shape = RoundedCornerShape(10.dp),
                            ) {
                                Text(msg, color = Color.White, fontSize = 13.sp, modifier = Modifier.padding(14.dp))
                            }
                        }
                    } else {
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            modifier = Modifier.padding(20.dp),
                        ) {
                            Text(
                                text = "Camera permission is required to scan Table QR codes.",
                                color = Color.White,
                                fontSize = 14.sp,
                            )
                            Spacer(modifier = Modifier.height(12.dp))
                            Button(
                                onClick = { permissionLauncher.launch(Manifest.permission.CAMERA) },
                                colors = ButtonDefaults.buttonColors(containerColor = AlthafColors.Emerald),
                            ) {
                                Text("Grant Camera Permission")
                            }
                        }
                    }
                }

                // Error + Manual QR Fallback
                Surface(
                    color = Color.White,
                    shape = RoundedCornerShape(bottomStart = 18.dp, bottomEnd = 18.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 12.dp),
                ) {
                    Column(
                        modifier = Modifier.padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        if (!errorMessage.isNullOrBlank()) {
                            Surface(
                                color = AlthafColors.CrimsonBg,
                                shape = RoundedCornerShape(8.dp),
                                border = BorderStroke(1.dp, AlthafColors.Crimson.copy(alpha = 0.35f)),
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text(
                                    text = errorMessage,
                                    color = AlthafColors.Crimson,
                                    fontSize = 12.sp,
                                    modifier = Modifier.padding(10.dp),
                                )
                            }
                        }
                        Text(
                            text = "Or paste Table QR token / URL manually:",
                            fontSize = 12.sp,
                            color = AlthafColors.TextSecondary,
                            fontWeight = FontWeight.Medium,
                        )
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            OutlinedTextField(
                                value = manualCode,
                                onValueChange = { manualCode = it },
                                placeholder = { Text("QR token or URL", fontSize = 13.sp) },
                                singleLine = true,
                                modifier = Modifier.weight(1f),
                            )
                            OutlinedButton(
                                onClick = {
                                    if (manualCode.isNotBlank()) onQrDetected(manualCode.trim())
                                },
                                enabled = !scanningBusy && manualCode.isNotBlank(),
                            ) {
                                Text("Verify")
                            }
                        }
                    }
                }
            }
        }
    }
}
