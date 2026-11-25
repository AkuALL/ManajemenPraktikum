import { dispatchNotification } from '../../functions/push-dispatch.mjs';

export function POST(request) {
  return dispatchNotification(request);
}
