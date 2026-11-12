/**
 * ─────────────────────────────────────────────────────────────────────────
 * Repositorio de autenticación
 * ─────────────────────────────────────────────────────────────────────────
 *
 * Responsabilidad:
 *   Encapsula las operaciones de Supabase relacionadas con el login y la
 *   seguridad de la cuenta. Son funciones puras de acceso a datos: no
 *   mantienen estado, no usan hooks, no saben nada de React. Cualquier
 *   controller puede llamarlas y obtener una Promise.
 *
 * Capas que atraviesa:
 *   LoginScreen → AuthContext → repositoryauth → Supabase (RPC o Auth API)
 *
 * Por qué existe esta separación:
 *   El AuthContext se encarga del estado reactivo de la sesión (session,
 *   user, loading). Pero las llamadas concretas a Supabase viven aquí para
 *   poder reutilizarlas desde otros lugares sin arrastrar el contexto de
 *   React: por ejemplo, la pantalla de registro llama directamente a
 *   checkUsernameAvailable sin pasar por el AuthContext.
 * ─────────────────────────────────────────────────────────────────────────
 */
import { requireSupabase } from '../supabase/client';
import { withRetry } from '../supabase/async';

/**
 * Resuelve el email asociado a un identificador de login.
 *
 * Acepta tanto un correo como un nombre de usuario:
 *   - Si el identificador contiene '@', el RPC lo trata como email y
 *     devuelve el mismo correo si la cuenta existe.
 *   - Si no contiene '@', busca en public.profiles por username
 *     (case-insensitive) y devuelve el email de esa cuenta.
 *
 * Retorna el email como string, o null si ninguna cuenta coincide con el
 * identificador. LoginScreen usa el null para mostrar "Credenciales
 * inválidas" antes de intentar el login y evitar un round-trip extra.
 *
 * Nota de seguridad (documentada como deuda técnica):
 *   Este RPC expone el email si se conoce el username. Para un proyecto
 *   escolar es aceptable, pero en producción debería reemplazarse por un
 *   endpoint backend que reciba identifier + password y devuelva la
 *   sesión directamente sin exponer el email.
 */
export async function resolveLoginEmail(identifier: string): Promise<string | null> {
  return withRetry(
    async () => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('resolve_login_email', {
        p_identifier: identifier,
      });
      if (error) throw error;
      return (data as string | null) ?? null;
    },
    { label: 'buscar cuenta' },
  );
}

/**
 * Verifica si un nombre de usuario está disponible antes del registro.
 *
 * RegisterScreen la llama después de validar el formato del username y
 * antes de llamar a signUp, para dar feedback inmediato si el nombre ya
 * está tomado. Evita que el usuario llene todo el formulario para
 * descubrir al final que el username choca con otro.
 *
 * La unicidad final la impone el índice único parcial de la tabla profiles,
 * así que si dos usuarios pasan esta verificación al mismo tiempo, uno de
 * los dos verá un error al guardar y podrá reintentar con otro nombre. Esa
 * ventana de carrera es aceptable: el peor caso es un mensaje de error
 * adicional, no una violación de la integridad.
 */
export async function checkUsernameAvailable(
  username: string,
): Promise<boolean> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('check_username_available', {
    p_username: username,
  });
  if (error) throw error;
  return Boolean(data);
}

/**
 * Cambia la contraseña del usuario autenticado.
 *
 * Supabase Auth maneja el hash y la sal del lado del servidor. El cliente
 * solo envía la nueva contraseña en texto claro por HTTPS; jamás se guarda
 * en AsyncStorage ni en memoria más allá de la duración del formulario.
 *
 * La sesión activa se mantiene después del cambio: el usuario no necesita
 * volver a iniciar sesión en este dispositivo, aunque sí en otros donde
 * tuviera sesión abierta.
 */
export async function changePassword(newPassword: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.auth.updateUser({ password: newPassword });
  if (error) throw error;
}