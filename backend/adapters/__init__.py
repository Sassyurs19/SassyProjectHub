"""Registry for project check-in adapters."""

from adapters.base import ProjectAdapter
from adapters.four_d_labs import FourDLabsAdapter

_ADAPTERS: dict[str, ProjectAdapter] = {
    "4dlabs": FourDLabsAdapter(),
}


def get_adapter(adapter_name: str) -> ProjectAdapter | None:
    """Return a registered check-in adapter by name."""
    return _ADAPTERS.get(adapter_name.strip().lower())
