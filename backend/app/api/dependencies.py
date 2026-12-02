"""
API dependencies
"""
from fastapi import Depends
from app.services.llm.base import LLMService
from app.config.settings import get_settings


def get_llm_service() -> LLMService:
    """Get LLM service instance"""
    return LLMService()


def get_settings_dependency():
    """Get settings instance"""
    return get_settings() 