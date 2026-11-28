# Crave

App para Android (app web instalable) que busca el lugar más cercano para comer
según lo que se te antoje (tacos, tortas, mariscos…), filtra por estrellas y
muestra los lugares en el mapa con botón **Cómo llegar** (abre Google Maps).

**Dirección de la app:** https://carlos81-debug.github.io/crave/

## Cómo funciona

| Modo | Qué necesita | Qué obtienes |
|---|---|---|
| **Gratis (OpenStreetMap)** | Nada | Lugares cercanos en el mapa. Sin estrellas ni "abierto ahora". |
| **Google** | Una clave de API de Google Maps (en ⚙ Ajustes) | Estrellas, número de reseñas, precio, filtro por calificación y "abierto ahora". |

Para el modo Google, activa **Maps JavaScript API** y **Places API (New)** en
[Google Cloud Console](https://console.cloud.google.com/google/maps-apis), crea una
clave y restríngela a la dirección web donde publiques la app.

## Probar en la PC

```powershell
node serve.js
```

Abre http://localhost:5180

## Instalarla en tu teléfono Android

La ubicación del teléfono solo funciona si la app está publicada en una dirección
**https://**. Opciones gratis:

1. **GitHub Pages**: sube esta carpeta a un repositorio y activa *Settings → Pages*.
2. **Netlify**: entra a https://app.netlify.com/drop con una cuenta gratis y arrastra esta carpeta.

Después, en el teléfono:

1. Abre la dirección en **Chrome**.
2. Menú ⋮ → **Agregar a la pantalla principal** → **Instalar**.
3. Ya tienes el icono "Crave" como cualquier otra app.

## Archivos

- `index.html`, `styles.css`, `app.js`: la app.
- `sw.js`, `manifest.webmanifest`, `icons/`: lo que la hace instalable y que abra sin conexión.
- `serve.js`: servidor para probarla en la PC (no hace falta publicarlo).
