# RepostWiper 2.0

Rediseño visual de RepostWiper para Android: panel claro, tarjetas Material 3, colores vivos, navegación inferior, logo vectorial y animación de desintegración tipo arena.

## Abrir y compilar
1. Descarga y descomprime el ZIP.
2. Abre la carpeta `RepostWiper-Pro` desde Android Studio.
3. Usa JDK 17 y deja que Gradle sincronice.
4. Ejecuta `app` en un dispositivo Android 7.0 o superior.
5. También puedes ejecutar el workflow **Build RepostWiper APK** desde GitHub Actions.

## Uso
1. Pulsa **Conectar TikTok** e inicia sesión en la página oficial dentro del WebView.
2. Abre tu perfil y entra manualmente a la sección **Compartidos/Reposts**.
3. Vuelve a Inicio y pulsa **Iniciar limpieza**.
4. Supervisa el proceso; puedes detenerlo en cualquier momento.

## Importante
- El inicio de sesión se realiza en TikTok; la app no solicita ni almacena tu contraseña.
- `cleaner.js` depende de la estructura web de TikTok y puede dejar de funcionar si TikTok cambia sus selectores.
- El orden más viejo → más reciente es orientativo: la interfaz no siempre expone fechas fiables y la app no puede garantizar cronología exacta.
- Revisa cuidadosamente la cuenta y la sección antes de iniciar. Usa la automatización solo en tu propia cuenta.
- La vista de arena es una animación visual de confirmación; no es una captura del contenido real del video.
- Esta versión no inventa un porcentaje de avance: TikTok no proporciona de forma fiable el total de compartidos que quedan.
