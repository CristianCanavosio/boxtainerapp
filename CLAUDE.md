# Reglas del repositorio

## Migraciones (desde el 4/12/2026)

Ver `docs/migraciones.md`. En corto:

- Toda migración nueva se corre primero en la base de prueba ("Boxtainer prueba"), nunca primero en la real.
- El mismo PR que trae `supabase/migrations/00xx_….sql` agrega su fila en `tools/verificar-migraciones.sql`
  (un chequeo que diga ✅ corrida / ❌ FALTA) y su fila en la bitácora de `docs/migraciones.md`.
- Regla de equipo: un PR con migración se mergea el mismo día en que se corre la migración en la base real, no antes.
  No mergear un PR con migración sin que la persona confirme que la corrió ese día en la real y el verificador dio ✅.
- Cada vez que la persona informe que corrió una migración (en prueba o en real), anotar fecha, quién y resultado del
  verificador en la bitácora.
- Las vistas previas de Vercel usan la base de prueba (`web/config.js`), salvo `boxtainerapp.vercel.app`.
- En el editor SQL de Supabase no usar tablas temporales ni tablas auxiliares entre sentencias.
