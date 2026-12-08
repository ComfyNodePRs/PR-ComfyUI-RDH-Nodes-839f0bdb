from .nodes import RDHPrompt, RDHResolutionCalculator, RDHPerformanceMonitor, VERSION

__version__ = VERSION
NODE_CLASS_MAPPINGS = {
    "RDHPrompt": RDHPrompt,
    "RDHResolutionCalculator": RDHResolutionCalculator,
    "RDHPerformanceMonitor": RDHPerformanceMonitor,
}
NODE_DISPLAY_NAME_MAPPINGS = {
    "RDHPrompt": f"🔴 RDH Prompt · v{VERSION}",
    "RDHResolutionCalculator": f"🔴 RDH Resolution Calculator · v{VERSION}",
    "RDHPerformanceMonitor": f"🔴 RDH Performance Monitor · v{VERSION}",
}
WEB_DIRECTORY = "./web"
__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]

try:
    from .performance import install_route
    install_route()
except Exception as exc:
    print(f"[RDH] Performance Monitor endpoint unavailable: {exc}")
