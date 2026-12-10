import io
import sys

from .replace import replace


def main() -> None:
    """Print the command line arguments with LaTeX replaced by Unicode."""
    if isinstance(sys.stdout, io.TextIOWrapper):
        sys.stdout.reconfigure(encoding='utf-8')  # not the default when piped on Windows
    print(' '.join(replace(f) for f in sys.argv[1:]))


if __name__ == '__main__':
    main()
