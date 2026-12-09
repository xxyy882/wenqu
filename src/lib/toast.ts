export type ToastType = 'info' | 'success' | 'error';

export interface ToastDetail {
  message: string;
  type?: ToastType;
}

export function toast(message: string, type: ToastType = 'info'): void {
  window.dispatchEvent(new CustomEvent<ToastDetail>('wenqu:toast', { detail: { message, type } }));
}
