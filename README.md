# Control de Comidas

Web para un negocio de comida: entregas diarias, clientes de Pago y Crédito, abonos, menú semanal con plantillas y buzón de sugerencias.

- **Público (sin iniciar sesión):** ve el *Menú de la semana* y puede dejar una sugerencia en el *Buzón* (el nombre es obligatorio).
- **Administrador (con usuario y contraseña):** ve todo — Entregas, Clientes, Abonos, Menú y las sugerencias recibidas.

Es una página estática (HTML + JS) que se publica gratis con **GitHub Pages**. Los datos y el inicio de sesión los guarda **Firebase** (plan gratuito Spark).
Mientras no configures Firebase, la página funciona en **modo demo** con los datos del Excel y no guarda nada.

## Instalación (una sola vez, ~15 minutos)

### 1. Crea el proyecto de Firebase
1. Entra a <https://console.firebase.google.com> y crea un proyecto (puedes desactivar Google Analytics).
2. **Build → Firestore Database → Crear base de datos** (modo producción, la región más cercana).
3. **Build → Authentication → Comenzar → Correo electrónico/contraseña → Habilitar.**
4. **Configuración del proyecto (engrane) → Tus apps → Web (`</>`)**: registra la app y copia el objeto `firebaseConfig`.

### 2. Crea tu usuario de administrador
1. **Authentication → Usuarios → Agregar usuario**: escribe tu correo y una contraseña segura (tú la eliges; no se guarda en este repositorio).
2. Copia el **UID** que aparece en la lista de usuarios.

### 3. Pega la configuración
1. En `config.js` reemplaza los valores de `firebaseConfig` por los que copiaste.
2. En `firestore.rules` reemplaza `PEGA_AQUI_TU_UID` por tu UID.
3. Copia todo `firestore.rules` en **Firestore Database → Reglas** y toca **Publicar**.

### 4. Autoriza tu dominio de GitHub Pages
**Authentication → Configuración → Dominios autorizados → Agregar dominio:** `jjvc210.github.io`

### 5. Publica en GitHub Pages
```powershell
git add .
git commit -m "Configurar Firebase"
git push
```
En GitHub: **Settings → Pages → Source: Deploy from a branch → `main` / `(root)` → Save**.
En 1–2 minutos queda en `https://jjvc210.github.io/control-comidas/`.

### 6. Carga tus datos del Excel
Entra a la web, toca **Administrar**, inicia sesión y toca **Importar desde Excel** (en *Entregas* o en *Clientes*). Elige tu archivo `.xlsx`: se lee en tu dispositivo, te muestra un resumen y al tocar **Importar** guarda clientes, entregas ✓ y abonos. El archivo nunca se sube a GitHub.

## Fotos del menú
En **Menú**, cada día tiene **📷 Agregar foto**. Desde el celular puedes tomar la foto o elegirla de la galería; se reduce a ~1000 px antes de guardarse y tus clientes la ven en *Menú de la semana*.

## Instalar como app (PWA)
- **Android (Chrome):** abre la web → menú ⋮ → **Instalar app** / **Agregar a pantalla principal**.
- **iPhone (Safari):** botón Compartir → **Agregar a pantalla de inicio**.

## Seguridad
- Los valores de `config.js` son públicos por diseño; lo que protege los datos son las reglas de `firestore.rules`.
- Solo el UID que pongas en las reglas puede leer clientes, saldos, abonos y sugerencias. Si alguien más crea una cuenta, no verá nada.
- Los datos de tus clientes nunca van en el código (que es público); viven solo en Firebase.
- Las sugerencias sin nombre (o con menos de 2 letras) se rechazan también en el servidor, no solo en la página.

## Probar en tu computadora
```powershell
npx serve .
```
Abre la dirección que muestra (los módulos JS no cargan abriendo el archivo con doble clic).

## Archivos
| Archivo | Qué hace |
|---|---|
| `index.html` | Estructura de la página |
| `styles.css` | Estilos (tema claro y oscuro) |
| `app.js` | Vistas, cálculos de saldo/deuda y acciones |
| `store.js` | Conexión con Firebase o modo demo |
| `config.js` | Tu configuración de Firebase |
| `firestore.rules` | Quién puede leer y escribir cada cosa |
| `manifest.webmanifest`, `sw.js`, `icons/` | Instalación como app (PWA) y logo |
