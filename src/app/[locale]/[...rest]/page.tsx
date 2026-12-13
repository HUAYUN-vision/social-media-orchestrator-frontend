import { notFound } from 'next/navigation';

// Ловит все неизвестные пути внутри локали, чтобы показать локализованную not-found.tsx.
// Сегмент ничего не рисует: notFound() бросает 404, и проверка instant навигации
// падает с «Could not validate instant». Для этой страницы мгновенный переход не нужен.
export const instant = false;

export default function CatchAllPage() {
  notFound();
}
