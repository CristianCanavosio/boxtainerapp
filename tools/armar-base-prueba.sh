#!/usr/bin/env bash
# Arma los archivos para cargar desde cero la base de PRUEBA ("Boxtainer prueba") en el editor SQL de Supabase.
# Uso: tools/armar-base-prueba.sh [carpeta de salida]   (por defecto: base-prueba/)
# Se pegan y corren en orden, uno por vez: 1a, 1b, 1c, 2, 3, 4. Ver docs/migraciones.md.
set -euo pipefail
cd "$(dirname "$0")/.."
out="${1:-base-prueba}"; mkdir -p "$out"; rm -f "$out"/*.sql
m=supabase/migrations
juntar() { # juntar <archivo de salida> <desde> <hasta>
  local dest="$out/$1" desde=$2 hasta=$3
  echo "-- BASE DE PRUEBA: migraciones $desde a $hasta juntas. SOLO en el proyecto \"Boxtainer prueba\"." > "$dest"
  for f in "$m"/*.sql; do
    n=$(basename "$f" | cut -c1-4)
    if [[ "$n" > "$desde" || "$n" == "$desde" ]] && [[ "$n" < "$hasta" || "$n" == "$hasta" ]]; then
      printf '\n-- ══════════ %s ══════════\n' "$(basename "$f")" >> "$dest"; cat "$f" >> "$dest"
    fi
  done
}
ultima=$(ls "$m" | tail -1 | cut -c1-4)
juntar 1a_migraciones_0001_a_0018.sql 0001 0018
juntar 1b_migraciones_0019_a_0027.sql 0019 0027
juntar 1c_migraciones_0028_a_0033.sql 0028 0033
cp supabase/prueba/2_usuarios_y_catalogo.sql "$out/2_usuarios_y_catalogo.sql"
juntar "3_migraciones_0034_a_${ultima}.sql" 0034 "$ultima"
cp supabase/prueba/4_datos_inventados.sql "$out/4_datos_inventados.sql"
cp tools/verificar-migraciones.sql "$out/5_verificar.sql"
cp supabase/prueba/6_datos_asistente.sql "$out/6_datos_asistente.sql"
ls -1 "$out"
