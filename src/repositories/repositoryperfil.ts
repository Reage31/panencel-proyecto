/**
 * ─────────────────────────────────────────────────────────────────────────
 * Repositorio de perfil del usuario
 * ─────────────────────────────────────────────────────────────────────────
 *
 * Responsabilidad:
 *   Actualizar los datos editables del perfil: nombre completo y nombre de
 *   usuario. El correo no se puede cambiar desde aquí porque requiere flujos
 *   de verificación de Supabase Auth (envío de correo de confirmación,
 *   reautenticación) que están fuera del alcance del proyecto.
 *
 * Modelo de datos relacionado:
 *   profiles (1 fila por usuario de auth.users)
 *   - full_name: nombre completo, editable
 *   - username: identificador alterno para login, editable, único
 *   - role: 'admin' | 'cliente', NO editable desde el cliente
 *
 * Capas que atraviesa:
 *   PerfilScreen → useAuth().refreshProfile → repositoryperfil → Supabase
 *
 * Resiliencia:
 *   Usa withRetry con 3 intentos y timeout de 15 segundos por intento,
 *   porque la operación es idempotente en el servidor. Reintentar tras un
 *   timeout es seguro: si la primera llamada alcanzó a guardar, la segunda
 *   simplemente actualiza los mismos valores.
 * ─────────────────────────────────────────────────────────────────────────
 */
import { requireSupabase } from '../supabase/client';
import { withRetry } from '../supabase/async';

export interface ProfileUpdateResult {
  full_name: string;
  username: string | null;
}

/**
 * Actualiza nombre completo y nombre de usuario del usuario autenticado.
 *
 * La RPC update_profile valida en el servidor antes de tocar la base:
 *   - Que haya sesión activa (auth.uid() no nulo).
 *   - Que el nombre no esté vacío.
 *   - Que el username cumpla el formato ^[a-zA-Z0-9_]{3,30}$ si se envía.
 *   - Que el username no esté tomado por otra cuenta (comparación
 *     case-insensitive contra el índice único parcial de profiles).
 *
 * El username es opcional: las cuentas legacy creadas antes de la migración
 * que añadió esa columna pueden seguir guardando nombre sin username, y un
 * usuario que aún no tiene uno puede asignarlo aquí por primera vez. Una vez
 * asignado, podrá iniciar sesión con ese username o con su correo.
 *
 * Retorna el nuevo estado del perfil tal como quedó en la base, para que
 * AuthContext pueda reflejarlo en el objeto User sin una consulta extra.
 */
export async function updateProfile(
  fullName: string,
  username: string | null,
): Promise<ProfileUpdateResult> {
  return withRetry(
    async () => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('update_profile', {
        p_full_name: fullName,
        p_username: username,
      });
      if (error) throw error;

      const result = data as { full_name: string; username: string | null };
      return {
        full_name: result.full_name,
        username: result.username,
      };
    },
    { label: 'actualizar perfil' },
  );
}