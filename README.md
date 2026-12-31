# CarteraLab — Portfolio & Radar

Aplicación web/PWA estilo *Apple Liquid Glass* para:

- Ver el rendimiento, distribución, mapa de calor y evolución de tu cartera frente a `MSCI World`, `S&P 500` o `Nasdaq 100`.
- Comparar hasta **5 empresas o ETFs** cara a cara (simulación de inversión desde fecha, radar multi-eje, riesgo vs rentabilidad y matriz de correlación).
- Descubrir nuevas empresas (más de **150 acciones y ETFs** del S&P 500, Europa y España, incl. `ETN`, `VRT`, `UNH`, `SPGI`, `NOV.DE`, `RZ2.DE`, `ASML.AS`, `LVMH`, etc.) según los huecos sectoriales, geográficos y de correlación de tu propia cartera.
- Gestionar tus compras/ventas en local (`localStorage`), importar listados CSV/Excel o backups JSON generados a partir de capturas.

## Privacidad

Todos tus datos de compras, liquidez y watchlist se guardan **únicamente en tu navegador**. No se envía ningún dato personal al repositorio.

## Datos de mercado

El workflow `.github/workflows/update-market.yml` consulta Yahoo Finance tres veces al día (L-V) y genera `market-data.json` con cotizaciones actuales, tipos de cambio y 2 años de histórico semanal.
